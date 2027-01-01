/* School: picks the school, the language and the section named in the address. */
import { APP_NAME } from "../brand.ts";
import { LANGUAGES, translator, type MessageKey } from "../school/i18n.ts";
import type { SchoolListing } from "../school/store.ts";
import { $, api, el, initShell } from "./lib/ui.ts";
import { attendance } from "./school/attendance.ts";
import { dashboard } from "./school/dashboard.ts";
import { createForm } from "./school/form.ts";
import { meals } from "./school/meals.ts";
import { button, errorText, openPage, pageHead, panel, storedLanguage, storeLanguage, type Section } from "./school/page.ts";
import { activity, classes, facilities, profile, staff } from "./school/people.ts";
import { reports } from "./school/reports.ts";

const SECTIONS = { dashboard, attendance, meals, reports, classes, staff, profile, facilities, activity } satisfies Record<string, Section>;
type SectionName = keyof typeof SECTIONS;
const isSection = (name: string): name is SectionName => Object.hasOwn(SECTIONS, name);
const pathOf = (name: SectionName) => (name === "dashboard" ? "/school" : `/school/${name}`);

const SCHOOL_KEY = "school.selected";
let schools: SchoolListing[] = [];

function currentSection(): SectionName {
  const name = location.pathname.split("/")[2] ?? "";
  return isSection(name) ? name : "dashboard";
}
const currentSchool = () => schools.find((school) => school.id === localStorage.getItem(SCHOOL_KEY)) ?? schools[0];

/** Only the latest drawing may show its result, so quick clicks can't mix two sections. */
let drawing = 0;

async function draw() {
  const turn = ++drawing;
  const language = storedLanguage();
  const t = translator(language);
  const name = currentSection();
  const view = $("view");
  document.documentElement.lang = language;
  document.title = `${t(`nav.${name}`)} · ${APP_NAME}`;
  for (const node of document.querySelectorAll<HTMLElement>("[data-message]")) node.textContent = t(node.dataset.message as MessageKey);
  for (const node of document.querySelectorAll<HTMLElement>("[data-language]")) node.setAttribute("aria-selected", String(node.dataset.language === language));
  drawSections(name);
  const school = currentSchool();
  if (!school) return view.replaceChildren(...setupView());
  drawSchoolPicker(school);
  const next = el("div", "workspace");
  try {
    const page = await openPage({ id: school.id, language, refresh: draw });
    await SECTIONS[name](page, next);
    if (turn === drawing) view.replaceChildren(next);
  } catch (error) {
    if (turn !== drawing) return;
    const box = panel();
    box.append(el("p", "status error", errorText(error, t)), button(t("action.retry"), () => void draw()));
    view.replaceChildren(box);
  }
}

function drawSections(current: SectionName) {
  const t = translator(storedLanguage());
  const nav = $("sections");
  nav.hidden = !schools.length;
  nav.setAttribute("aria-label", t("shell.school"));
  nav.replaceChildren(
    ...Object.keys(SECTIONS).filter(isSection).map((name) => {
      const link = el("a", undefined, t(`nav.${name}`));
      link.href = pathOf(name);
      if (name === current) link.setAttribute("aria-current", "page");
      return link;
    }),
  );
  nav.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function drawSchoolPicker(current: SchoolListing) {
  const picker = $<HTMLSelectElement>("school");
  picker.hidden = schools.length < 2;
  picker.replaceChildren(...schools.map((school) => new Option(school.name, school.id, false, school.id === current.id)));
  picker.setAttribute("aria-label", translator(storedLanguage())("shell.school"));
  picker.onchange = () => {
    localStorage.setItem(SCHOOL_KEY, picker.value);
    void draw();
  };
}

function setupView(): HTMLElement[] {
  const t = translator(storedLanguage());
  const box = panel();
  box.append(
    el("p", "hint", t("setup.hint")),
    createForm({
      fields: [{ name: "name", label: t("school.name"), kind: "text", isRequired: true }],
      t,
      submitLabel: t("setup.create"),
      async onSubmit(entered) {
        await api("POST", "/api/schools", entered);
        await loadSchools();
      },
    }),
  );
  return [pageHead(t("setup.title")), box];
}

async function loadSchools() {
  ({ schools } = await api<{ schools: SchoolListing[] }>("GET", "/api/schools"));
  await draw();
}

for (const language of LANGUAGES) {
  document.querySelector<HTMLButtonElement>(`[data-language="${language}"]`)!.onclick = () => {
    storeLanguage(language);
    void draw();
  };
}
// Sections change without reloading the page.
document.addEventListener("click", (event) => {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="/school"]');
  if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  history.pushState(null, "", link.href);
  window.scrollTo(0, 0);
  void draw();
});
window.addEventListener("popstate", () => void draw());

void initShell();
loadSchools().catch((error) => $("view").replaceChildren(el("p", "status error", errorText(error))));
