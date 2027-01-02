/* Forms: what has been made, with the two links and the questions. */
import type { PayloadItem } from "../mcq/script.ts";
import { api } from "./lib/api.ts";
import { errorText } from "./lib/errors.ts";
import { shortDate, words } from "./lib/language.ts";
import { startLanguage, startShell } from "./lib/shell.ts";
import { noAnswerChip, optionRow, questionCard, questionText, sectionRow } from "./quiz/question.ts";
import { linkTo } from "./ui/button.ts";
import { $, box, el, nest, show } from "./ui/dom.ts";
import { chip, disclosure, tabs } from "./ui/layout.ts";
import { linkRow } from "./ui/links.ts";
import { failure, loadInto, skeletonLines } from "./ui/loading.ts";
import { run } from "./ui/save.ts";
import { toast } from "./ui/toast.ts";

interface FormItem {
  id: string;
  title: string;
  status: "pending" | "created" | "failed";
  error: string | null;
  questionCount: number;
  editUrl: string | null;
  studentUrl: string | null;
  publishedUrl: string | null;
  responseCount: number | null;
  acceptingResponses: boolean | null;
  createdAt: string;
}
const FILTERS = ["all", "created", "failed"] as const;
type Filter = (typeof FILTERS)[number];

let forms: FormItem[] | null = null;
let filter: Filter = "all";

const LETTERS = "ABCDEFGHIJ";
/** "A) written" as its label and text. */
function splitOption(option: string, index: number) {
  const found = option.match(/^\s*\(?([A-Za-z]|अ|ब|क|ड|स|द|इ)\)\s+(.*)$/s);
  return found ? { label: found[1]!, text: found[2]! } : { label: LETTERS[index] ?? String(index + 1), text: option };
}
function questionList(items: PayloadItem[]): HTMLElement {
  const list = box("qscroll small");
  list.tabIndex = 0;
  list.setAttribute("aria-label", words()("quiz.questionsAndAnswers"));
  let number = 0;
  for (const item of items) {
    if ("section" in item) {
      list.append(sectionRow(item.section, item.help));
      continue;
    }
    const isUnanswered = item.answer < 0;
    const options = item.options.map((option, index) => {
      const { label, text } = splitOption(option, index);
      return optionRow(el("div", "static"), label, text, index === item.answer);
    });
    list.append(questionCard(++number, isUnanswered, [isUnanswered && noAnswerChip()], ...questionText(item.q, item.word), box("opts", ...options)));
  }
  return list;
}

function formRow(form: FormItem): HTMLElement {
  const t = words();
  const isMade = form.status === "created";
  const facts = [t("forms.questionCount", { count: form.questionCount }), shortDate(form.createdAt), isMade && t("forms.responseCount", { count: form.responseCount ?? 0 })].filter(Boolean);
  const state = isMade ? form.acceptingResponses === false && chip(t("forms.isClosed")) : chip(t(form.status === "failed" ? "forms.isFailed" : "forms.isPending"), "warn");
  const body = box("");
  const list = disclosure(t("quiz.questions"), body);
  list.addEventListener("toggle", () => {
    if (!list.open || body.childElementCount) return;
    void loadInto(body, skeletonLines(3), async () => {
      const found = await api<{ form: { payload: { items: PayloadItem[] } } }>("GET", `/api/forms/${form.id}`);
      return [questionList(found.form.payload.items)];
    });
  });
  const title = box("form-title", el("h3", undefined, form.title), el("span", "muted num", facts.join(" · ")));
  const links = isMade ? box("links", linkRow(t("action.edit"), form.editUrl), linkRow(t("quiz.linkStudents"), form.studentUrl ?? form.publishedUrl)) : form.error && el("div", "note", form.error);
  return nest(el("article", form.status === "failed" ? "form-row failed" : "form-row"), box("form-head", title, state), links, list);
}

function draw() {
  if (!forms) return;
  const t = words();
  const made = forms.filter(({ status }) => status === "created");
  const failed = forms.filter(({ status }) => status === "failed").length;
  $("st-forms").textContent = String(made.length);
  $("st-questions").textContent = String(made.reduce((sum, { questionCount }) => sum + questionCount, 0));
  $("st-responses").textContent = String(made.reduce((sum, { responseCount }) => sum + (responseCount ?? 0), 0));

  const labels: Record<Filter, string> = { all: t("quiz.all", { count: forms.length }), created: t("forms.created", { count: made.length }), failed: t("forms.failed", { count: failed }) };
  const offered = FILTERS.filter((key) => key !== "failed" || failed > 0 || filter === "failed");
  const pick = (key: string) => {
    filter = key as Filter;
    draw();
  };
  show($("filters"), tabs(t("quiz.show"), offered.map((key) => ({ key, label: labels[key] })), filter, pick));

  const shown = forms.filter(({ status }) => filter === "all" || status === filter);
  const empty = () => (forms!.length ? box("empty", t("forms.noneHere")) : box("empty", `${t("forms.none")} `, linkTo(t("forms.makeOne"), "/")));
  $("list").replaceChildren(...(shown.length ? shown.map(formRow) : [empty()]));
}

async function load() {
  $("list").replaceChildren(...skeletonLines(4));
  try {
    ({ forms } = await api<{ forms: FormItem[] }>("GET", "/api/forms?limit=200"));
    draw();
  } catch (error) {
    $("list").replaceChildren(failure(error, () => void load()));
  }
}
async function refresh() {
  const t = words();
  const found = await api<{ forms: FormItem[]; unavailable: string[] }>("POST", "/api/forms/stats");
  forms = found.forms;
  draw();
  const missing = found.unavailable.length;
  toast(missing ? t("forms.unavailable", { count: missing }) : t("forms.refreshed"), missing ? "problem" : "done");
}
$("refresh").onclick = () => void run($<HTMLButtonElement>("refresh"), refresh);

startLanguage(draw);
// Who is signed in and the list load together, not one after the other.
startShell().catch((error) => toast(errorText(error)));
void load();
