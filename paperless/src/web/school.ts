/* School: picks the school, the language and the section named in the address. */
import { APP_NAME } from "../brand.ts";
import { translator, type MessageKey, type Translate } from "../school/i18n.ts";
import type { SchoolListing } from "../school/store.ts";
import { showLanguage, storedLanguage, storeLanguage } from "./lib/language.ts";
import { $, api, el, initShell, markNav } from "./lib/ui.ts";
import { amounts } from "./school/amounts.ts";
import { dishes } from "./school/dishes.ts";
import { menu, menus } from "./school/menu.ts";
import { button, errorText, openPage, panel, type Section } from "./school/page.ts";
import { reports } from "./school/reports.ts";
import { SETTINGS, settings, type SettingName } from "./school/settings.ts";
import { classesStep, nameStep, readyStep, stockStep } from "./school/setup.ts";
import { stock } from "./school/stock.ts";
import { today } from "./school/today.ts";
import { openTour } from "./school/tour.ts";

interface Place {
  nav: string;
  title: MessageKey;
  draw: Section;
}
const PLACES: Record<string, Place> = {
  today: { nav: "today", title: "nav.dashboard", draw: today },
  meals: { nav: "meals", title: "nav.meals", draw: menu },
  menus: { nav: "meals", title: "menu.library", draw: menus },
  dishes: { nav: "meals", title: "nav.dishes", draw: dishes },
  stock: { nav: "meals", title: "nav.stock", draw: stock },
  amounts: { nav: "meals", title: "nav.amounts", draw: amounts },
  reports: { nav: "reports", title: "nav.reports", draw: reports },
  settings: { nav: "school", title: "nav.settings", draw: settings(null) },
  ...Object.fromEntries((Object.keys(SETTINGS) as SettingName[]).map((name) => [name, { nav: "school", title: SETTINGS[name].title, draw: settings(name) }])),
};
/** The section named in the address. Anything else, such as the former /school/attendance, is Today. */
function currentPlace(): Place {
  const name = location.pathname.split("/")[2] ?? "";
  return Object.hasOwn(PLACES, name) ? PLACES[name]! : PLACES.today!;
}

const SCHOOL_KEY = "school.selected";
let schools: SchoolListing[] = [];
const currentSchool = () => schools.find((school) => school.id === localStorage.getItem(SCHOOL_KEY)) ?? schools[0];
/** The school whose classes were added just now, until its stock is in and the summary of what was filled in has been read. */
let justSetUp: { id: string; step: "stock" | "ready"; isStockFilled: boolean } | null = null;

/** Only the latest drawing may show its result, so quick clicks can't mix two sections. */
let drawing = 0;

async function draw() {
  const turn = ++drawing;
  const language = storedLanguage();
  const t = translator(language);
  const place = currentPlace();
  const view = $("view");
  showLanguage(language, t);
  $("language").textContent = language === "mr" ? "English" : "मराठी";
  $("language").lang = language === "mr" ? "en" : "mr";
  markNav(place.nav);
  const school = currentSchool();
  $("tour").hidden = !school;
  if (!school) {
    document.title = `${t("setup.nameTitle")} · ${APP_NAME}`;
    return view.replaceChildren(nameStep(t, openNewSchool));
  }
  drawSchoolPicker(school, t);
  const next = el("div", "workspace");
  try {
    const page = await openPage({ id: school.id, language, refresh: draw });
    document.title = `${t(place.title)} · ${APP_NAME}`;
    if (!page.classes.length && place === PLACES.today) {
      next.append(
        classesStep(page, async () => {
          justSetUp = { id: school.id, step: "stock", isStockFilled: false };
          await draw();
        }),
      );
    } else if (justSetUp?.id === school.id && place === PLACES.today && justSetUp.step === "stock") {
      next.append(
        stockStep(page, async (isStockFilled) => {
          justSetUp = { id: school.id, step: "ready", isStockFilled };
          window.scrollTo(0, 0);
          await draw();
        }),
      );
    } else if (justSetUp?.id === school.id && place === PLACES.today) {
      const leave = () => (justSetUp = null);
      next.append(readyStep(page, justSetUp.isStockFilled, () => (leave(), void draw().then(() => openTour(language))), () => (leave(), void draw())));
    } else await place.draw(page, next);
    if (turn !== drawing) return;
    const key = (document.activeElement as HTMLElement | null)?.dataset.key;
    view.replaceChildren(next);
    if (key) next.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  } catch (error) {
    if (turn !== drawing) return;
    const box = panel();
    box.append(el("p", "status error", errorText(error, t)), button(t("action.retry"), () => void draw()));
    view.replaceChildren(box);
  }
}

function drawSchoolPicker(current: SchoolListing, t: Translate) {
  const picker = $<HTMLSelectElement>("school");
  picker.hidden = schools.length < 2;
  picker.replaceChildren(...schools.map((school) => new Option(school.name, school.id, false, school.id === current.id)));
  picker.setAttribute("aria-label", t("shell.school"));
  picker.onchange = () => {
    localStorage.setItem(SCHOOL_KEY, picker.value);
    void draw();
  };
}

async function loadSchools() {
  ({ schools } = await api<{ schools: SchoolListing[] }>("GET", "/api/schools"));
  await draw();
}
async function openNewSchool(id: string) {
  localStorage.setItem(SCHOOL_KEY, id);
  await loadSchools();
}

/** Sections change without reloading the page. */
async function open(path: string) {
  history.pushState(null, "", path);
  window.scrollTo(0, 0);
  await draw();
}

$("language").hidden = false;
$("language").onclick = () => {
  storeLanguage(storedLanguage() === "mr" ? "en" : "mr");
  void draw();
};
$("tour").onclick = () => openTour(storedLanguage());
document.addEventListener("click", (event) => {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="/school"]');
  if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  void open(link.pathname);
});
window.addEventListener("popstate", () => void draw());

const showError = (error: unknown) => $("view").replaceChildren(el("p", "status error", errorText(error)));
loadSchools().catch(showError);
initShell().catch(showError);
