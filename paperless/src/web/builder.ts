/* New quiz: read a paper, check the answers, make the Google Form. */
import { api, ApiError } from "./lib/api.ts";
import { readDocx } from "./lib/docx.ts";
import { DraftStore } from "./lib/drafts.ts";
import { errorText } from "./lib/errors.ts";
import { EXAMPLE_NAME, EXAMPLE_PAPER } from "./lib/example.ts";
import { words } from "./lib/language.ts";
import { buildPayload, defaultSettings, docxToLines, isQuestion, isSection, needsLook, parse, parseText, splitLines, type FormSettings, type QuizModel } from "./lib/mcq.ts";
import { startLanguage, startShell, type Me } from "./lib/shell.ts";
import { reviewCard } from "./quiz/reviewCard.ts";
import { sectionRow } from "./quiz/question.ts";
import { $, box, el, show } from "./ui/dom.ts";
import { tick } from "./ui/icons.ts";
import { tabs } from "./ui/layout.ts";
import { linkRow } from "./ui/links.ts";
import { run } from "./ui/save.ts";
import { toast } from "./ui/toast.ts";

interface MadeForm {
  editUrl: string | null;
  studentUrl: string | null;
  publishedUrl: string | null;
}
type Filter = "all" | "flag";
/** The quiz being checked. */
interface Quiz {
  model: QuizModel;
  /** Name of the file it came from, or null when it was pasted. */
  fileName: string | null;
  isExample: boolean;
  settings: FormSettings;
}
/** Kept until the form is made, so a refresh doesn't lose the checking. */
const drafts = new DraftStore<Quiz>("quiz");
const DRAFT = "current";

let quiz: Quiz | null = null;
let filter: Filter = "all";
let isMaking = false;
let made: MadeForm | null = null;
let me: Me | null = null;
const editing = new Set<number>();
/** Question number by its place in the paper, from the last time the list was drawn. */
const numbers = new Map<number, number>();

const questions = () => quiz?.model.items.filter(isQuestion) ?? [];
const keepDraft = () => void (quiz && drafts.set(DRAFT, quiz));
function setLine(id: string, text: string) {
  $(id).textContent = text;
  $(id).hidden = !text;
}

/* Loading a paper */

/** The start screen, or the quiz being checked. */
function showStart(isOpen: boolean) {
  $("start").hidden = !isOpen;
  $("workspace").hidden = isOpen;
  $("back").hidden = !quiz;
  $("paste").hidden = true;
  setLine("status", "");
  window.scrollTo(0, 0);
}

function open(model: QuizModel, source: { fileName: string | null; isExample?: boolean }) {
  const t = words();
  const name = source.fileName ?? t("quiz.pastedName");
  if (!model.items.some(isQuestion)) return setLine("status", t("quiz.error.noQuestions", { name }));
  const { title, description, confirm } = defaultSettings(model, name.replace(/\.[^.]+$/, ""));
  quiz = { model, fileName: source.fileName, isExample: source.isExample ?? false, settings: { ...readSettings(), title, description, confirm } };
  keepDraft();
  editing.clear();
  filter = "all";
  made = null;
  setLine("make-status", "");
  fillSettings();
  showStart(false);
  draw();
}

async function readFile(file: File) {
  const t = words();
  const name = file.name || "paper";
  const extension = name.split(".").pop()?.toLowerCase();
  if (extension === "pdf" || extension === "doc") return setLine("status", t(`quiz.error.${extension}`));
  try {
    if (extension !== "docx") return open(parse(splitLines(await file.text())), { fileName: name });
    const document = await readDocx(file);
    if (!document) return setLine("status", t("quiz.error.notWord", { name }));
    open(parse(docxToLines(document)), { fileName: name });
  } catch {
    setLine("status", t("quiz.error.unreadable", { name }));
  }
}

/* Checking the questions */

function drawCounts() {
  const t = words();
  const all = questions();
  const options = [
    { key: "all", label: t("quiz.all", { count: all.length }) },
    { key: "flag", label: t("quiz.toCheck", { count: all.filter(needsLook).length }) },
  ];
  show(
    $("filters"),
    tabs(t("quiz.show"), options, filter, (key) => {
      filter = key as Filter;
      draw();
    }),
  );
  const marks = Math.max(0, Math.floor(quiz?.settings.points ?? 0) || 0);
  $("review-meta").textContent = t("quiz.marks", { count: all.length * marks });
  $("suggest").hidden = !me?.features.answerSuggestions || all.every(({ answer }) => answer >= 0);
}

function cardAt(index: number): HTMLElement | null {
  const question = quiz?.model.items[index];
  if (!question || !isQuestion(question)) return null;
  const card = reviewCard({
    question,
    number: numbers.get(index) ?? 0,
    isEditing: editing.has(index),
    onEdit(isEditing) {
      if (isEditing) editing.add(index);
      else editing.delete(index);
      redrawCard(index)?.querySelector<HTMLElement>(isEditing ? "textarea" : ".q-head button")?.focus({ preventScroll: true });
    },
    onChange(focus) {
      const fresh = redrawCard(index);
      if (focus === "answer") fresh?.querySelector<HTMLElement>(".opt.is-correct")?.focus({ preventScroll: true });
      if (focus === "lastOption") [...(fresh?.querySelectorAll<HTMLElement>("input.edit-field") ?? [])].at(-1)?.focus();
    },
    onType: keepDraft,
  });
  card.id = `q-${index}`;
  return card;
}
/** Replaces one card and the counts. A card fixed under "Needs a look" stays until the tab changes, so nothing jumps. */
function redrawCard(index: number): HTMLElement | null {
  keepDraft();
  const card = cardAt(index);
  if (card) $(`q-${index}`)?.replaceWith(card);
  drawCounts();
  drawMaking();
  return card;
}

function drawList() {
  const list = $("list");
  const top = list.scrollTop;
  numbers.clear();
  const cards: HTMLElement[] = [];
  quiz?.model.items.forEach((item, index) => {
    if (isSection(item)) {
      if (filter === "all") cards.push(sectionRow(item.section, item.help));
      return;
    }
    numbers.set(index, numbers.size + 1);
    if (filter === "all" || needsLook(item)) cards.push(cardAt(index)!);
  });
  const nothing = () => box("empty", words()(filter === "flag" ? "quiz.nothingToCheck" : "quiz.noQuestions"));
  list.replaceChildren(...(cards.length ? cards : [nothing()]));
  list.scrollTop = top;
}

/* Making the form */

const TEXTS = { title: "s-title", description: "s-desc", confirm: "s-confirm" } as const;
const CHECKS = { student: "s-student", keepLetters: "s-letters", headings: "s-headings", pages: "s-pages", shuffle: "s-shuffle" } as const;
type TextSetting = keyof typeof TEXTS;
type CheckSetting = keyof typeof CHECKS;

function readSettings(): FormSettings {
  const texts = Object.fromEntries(Object.entries(TEXTS).map(([name, id]) => [name, $<HTMLInputElement>(id).value])) as Record<TextSetting, string>;
  const checks = Object.fromEntries(Object.entries(CHECKS).map(([name, id]) => [name, $<HTMLInputElement>(id).checked])) as Record<CheckSetting, boolean>;
  return { ...texts, ...checks, points: Number($<HTMLInputElement>("s-points").value) };
}
function fillSettings() {
  if (!quiz) return;
  for (const [name, id] of Object.entries(TEXTS)) $<HTMLInputElement>(id).value = quiz.settings[name as TextSetting];
  for (const [name, id] of Object.entries(CHECKS)) $<HTMLInputElement>(id).checked = quiz.settings[name as CheckSetting];
  $<HTMLInputElement>("s-points").value = String(quiz.settings.points);
}

function drawMaking() {
  const t = words();
  const unanswered = questions().filter(({ answer }) => answer < 0).length;
  let warning = "";
  if (me && (me.google.missingScopes.length || !me.google.connected)) warning = t("quiz.noAccess");
  else if (me && !me.executorConfigured) warning = t("quiz.notSetUp");
  else if (unanswered) warning = t("quiz.noAnswers", { count: unanswered });
  setLine("warn", warning);

  const control = $<HTMLButtonElement>("make");
  control.disabled = isMaking || !quiz;
  control.setAttribute("aria-busy", String(isMaking));
  control.textContent = t(isMaking ? "quiz.creating" : "quiz.create");

  $("made").hidden = !made;
  if (made) show($("made"), box("made-head", tick(true), el("span", undefined, t("quiz.created"))), linkRow(t("action.edit"), made.editUrl), linkRow(t("quiz.linkStudents"), made.studentUrl ?? made.publishedUrl));
}

async function make() {
  if (!quiz || isMaking) return;
  isMaking = true;
  made = null;
  setLine("make-status", "");
  drawMaking();
  try {
    const { form } = await api<{ form: MadeForm }>("POST", "/api/forms", { payload: buildPayload(quiz.model, quiz.settings), source: "app" });
    made = form;
    drafts.delete(DRAFT);
    toast(words()("quiz.created"), "done");
  } catch (error) {
    const invalid = error instanceof ApiError ? (error.details as { errors?: string[] } | undefined)?.errors?.[0] : undefined;
    // The form may have been made before the connection dropped. Trying again would make a second one.
    const isUnknown = error instanceof ApiError && error.status === 0;
    setLine("make-status", isUnknown ? words()("quiz.maybeMade") : (invalid ?? errorText(error)));
  } finally {
    isMaking = false;
    drawMaking();
  }
}

/** Fills missing answers from the configured provider. Off until the server has one. */
async function suggest() {
  const all = questions();
  const missing = all.flatMap((question, index) => (question.answer < 0 ? [{ index, question: question.q, options: question.options.map(({ text }) => text), word: question.word || undefined }] : []));
  const { answers } = await api<{ answers: { index: number; answer: number }[] }>("POST", "/api/answers/suggest", { questions: missing });
  for (const { index, answer } of answers) {
    const question = all[index];
    if (!question || question.answer >= 0 || !question.options[answer]) continue;
    question.answer = answer;
    question.flags = question.flags.filter((flag) => flag.t !== "noanswer");
  }
  keepDraft();
  draw();
}

function draw() {
  const t = words();
  if (quiz) $("file-name").textContent = quiz.isExample ? t("quiz.exampleName") : (quiz.fileName ?? t("quiz.pastedName"));
  $("example-tag").hidden = !quiz?.isExample;
  drawCounts();
  drawList();
  drawMaking();
}

/* Controls that are always on the page */

const file = $<HTMLInputElement>("file");
const pasted = $<HTMLTextAreaElement>("paste-text");
$("pick").onclick = () => file.click();
file.onchange = () => {
  const chosen = file.files?.[0];
  if (chosen) void readFile(chosen);
  file.value = "";
};
$("replace").onclick = () => showStart(true);
$("back").onclick = () => showStart(false);
$("example").onclick = () => open(parseText(EXAMPLE_PAPER), { fileName: EXAMPLE_NAME, isExample: true });
$("paste-open").onclick = () => {
  $("paste").hidden = false;
  pasted.focus();
};
$("paste-cancel").onclick = () => ($("paste").hidden = true);
$("paste-go").onclick = () => (pasted.value.trim() ? open(parseText(pasted.value), { fileName: null }) : setLine("status", words()("quiz.error.empty")));
$("make").onclick = make;
$("suggest").onclick = () => void run($<HTMLButtonElement>("suggest"), suggest);
$("form-settings").oninput = () => {
  if (!quiz) return;
  quiz.settings = readSettings();
  keepDraft();
  drawCounts();
};

const drop = $("drop");
document.addEventListener("dragover", (event) => {
  event.preventDefault();
  drop.classList.toggle("over", drop.contains(event.target as Node));
});
document.addEventListener("dragleave", () => drop.classList.remove("over"));
document.addEventListener("drop", (event) => {
  event.preventDefault();
  drop.classList.remove("over");
  const dropped = event.dataTransfer?.files[0];
  if (dropped) void readFile(dropped);
});

startLanguage(draw);
if (!document.body.hasAttribute("data-preview")) startShell().then(
  (found) => {
    me = found;
    // A paper opened before this was known has nowhere to be kept until now.
    if (quiz) keepDraft();
    else if ((quiz = drafts.get(DRAFT))) {
      fillSettings();
      showStart(false);
      return draw();
    }
    drawCounts();
    drawMaking();
  },
  (error) => toast(errorText(error)),
);
