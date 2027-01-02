/* School: picks the school, the language and the section named in the address, and draws it. */
import { APP_NAME } from "../brand.ts";
import { monthOf, today as todayDate } from "../school/calendar.ts";
import type { MessageKey } from "../school/i18n.ts";
import type { SchoolListing } from "../school/store.ts";
import { api, isAborted } from "./lib/api.ts";
import { SchoolClient } from "./lib/client.ts";
import { errorText } from "./lib/errors.ts";
import { storedLanguage, words } from "./lib/language.ts";
import { markNav, startLanguage, startShell, type Me } from "./lib/shell.ts";
import { amounts } from "./school/amounts.ts";
import { dishes } from "./school/dishes.ts";
import { menu, menus } from "./school/menu.ts";
import { makePage, rememberShown, restoreShown, type Entrance, type SchoolData, type Section, type Shown } from "./school/page.ts";
import { reports } from "./school/reports.ts";
import { SETTINGS, settings, type SettingName } from "./school/settings.ts";
import { setupStep, startSetup, type SetupStep } from "./school/setup.ts";
import { stock } from "./school/stock.ts";
import { attendancePath, today } from "./school/today.ts";
import { $, animate, show } from "./ui/dom.ts";
import { failure, skeletonPage } from "./ui/loading.ts";
import { toast } from "./ui/toast.ts";

interface Place {
  nav: string;
  title: MessageKey;
  draw: Section;
  /** What it asks the server for, fetched ahead when its link is pointed at. */
  needs?: (shown: Shown) => string[];
}
const meals = (title: MessageKey, draw: Section): Place => ({ nav: "meals", title, draw, needs: ({ month }) => [`/meals?month=${month}`] });
const PLACES: Record<string, Place> = {
  today: { nav: "today", title: "nav.dashboard", draw: today, needs: ({ date }) => [attendancePath(date), `/meals?month=${monthOf(date)}`] },
  meals: meals("nav.meals", menu),
  menus: meals("menu.library", menus),
  dishes: meals("nav.dishes", dishes),
  stock: meals("nav.stock", stock),
  amounts: meals("nav.amounts", amounts),
  reports: { nav: "reports", title: "nav.reports", draw: reports, needs: () => ["/reports"] },
  settings: { nav: "school", title: "nav.settings", draw: settings(null) },
  ...Object.fromEntries((Object.keys(SETTINGS) as SettingName[]).map((name) => [name, { nav: "school", title: SETTINGS[name].title, draw: settings(name) }])),
};
/** The section an address names. Anything else, such as the former /school/attendance, is Today. */
function placeAt(path: string): Place {
  const name = path.split("/")[2] ?? "";
  return Object.hasOwn(PLACES, name) ? PLACES[name]! : PLACES.today!;
}

const SCHOOL_KEY = "school.selected";
/** Loading quicker than this shows no placeholder, so nothing flickers. */
const PATIENCE_MS = 180;

const view = $("view");
const shown = restoreShown();
const clients = new Map<string, SchoolClient>();
let schools: SchoolListing[] | null = null;
let signedIn: Promise<Me> | null = null;
const SETUP_KEY = "school.setup";
/** Set while a school is being added, until its last step has been read. Kept through a refresh. */
let setup = JSON.parse(localStorage.getItem(SETUP_KEY) ?? "null") as { id: string; step: SetupStep } | null;
function setSetup(next: typeof setup) {
  setup = next;
  if (next) localStorage.setItem(SETUP_KEY, JSON.stringify(next));
  else localStorage.removeItem(SETUP_KEY);
}
/** Cancels the drawing under way, so a slow answer can never replace a newer page. */
let drawing = new AbortController();

const currentSchool = () => schools!.find((school) => school.id === localStorage.getItem(SCHOOL_KEY)) ?? schools![0];
function clientOf(id: string): SchoolClient {
  const client = clients.get(id) ?? new SchoolClient(`/api/schools/${id}`);
  clients.set(id, client);
  return client;
}

/** `entrance` is given when something else is being shown. Without it the same page is brought up to date in place. */
async function draw(entrance?: Entrance) {
  drawing.abort();
  const { signal } = (drawing = new AbortController());
  if (!schools) return;
  const t = words();
  const place = placeAt(location.pathname);
  const school = currentSchool();
  rememberShown(shown);
  markNav(place.nav);
  document.title = `${t(school ? place.title : "setup.nameTitle")} · ${APP_NAME}`;
  drawSchoolPicker(school);

  const next = document.createElement("div");
  const waiting = entrance ? setTimeout(() => view.replaceChildren(...skeletonPage()), PATIENCE_MS) : 0;
  view.setAttribute("aria-busy", "true");
  try {
    if (!school) startSetup(next, openNewSchool);
    else {
      const client = clientOf(school.id);
      const page = makePage(await client.get<SchoolData>("", signal), {
        language: storedLanguage(),
        shown,
        get: (path, own) => client.get(path, own ? AbortSignal.any([signal, own]) : signal),
        send: (method, path, body) => client.send(method, path, body),
        showAddress: (path) => history.replaceState(history.state, "", path),
        url: client.url,
        draw,
        say: (text) => toast(text, "done"),
      });
      const isSettingUp = place === PLACES.today && (setup?.id === school.id || !page.classes.length);
      if (isSettingUp) {
        const step = setup?.id === school.id ? setup.step : "classes";
        // The classes are there already when they were saved but the answer was lost.
        setupStep(page, next, step === "classes" && page.classes.length ? "stock" : step, async (step) => {
          setSetup(step && { id: school.id, step });
          window.scrollTo(0, 0);
          await draw("enter");
        });
      } else await place.draw(page, next);
    }
    signal.throwIfAborted();
    const scroll = window.scrollY;
    show(view, ...next.childNodes);
    if (entrance) animate(view, entrance);
    else window.scrollTo(0, scroll);
  } catch (error) {
    if (signal.aborted || isAborted(error)) return;
    // What is already on screen is worth more than an error in its place.
    if (!entrance && view.childElementCount && !view.querySelector(".skeleton")) toast(errorText(error), "problem", { label: t("action.retry"), run: () => void draw() });
    else view.replaceChildren(failure(error, () => void draw(entrance ?? "enter")));
  } finally {
    clearTimeout(waiting);
    if (!signal.aborted) view.removeAttribute("aria-busy");
  }
}

function drawSchoolPicker(current: SchoolListing | undefined) {
  const picker = $<HTMLSelectElement>("school");
  picker.hidden = schools!.length < 2;
  picker.replaceChildren(...schools!.map((school) => new Option(school.name, school.id, false, school.id === current?.id)));
  picker.onchange = () => {
    localStorage.setItem(SCHOOL_KEY, picker.value);
    void draw("enter");
  };
}

async function loadSchools() {
  try {
    // Pages open with the drafts of whoever is signed in, so that has to be known first.
    [{ schools }] = await Promise.all([api<{ schools: SchoolListing[] }>("GET", "/api/schools"), (signedIn ??= startShell())]);
  } catch (error) {
    if (!schools) signedIn = null;
    return view.replaceChildren(failure(error, () => void loadSchools()));
  }
  await draw("enter");
}
async function openNewSchool(id: string) {
  localStorage.setItem(SCHOOL_KEY, id);
  setSetup({ id, step: "classes" });
  await loadSchools();
}

// Moving between sections, without reloading the page

history.scrollRestoration = "manual";
async function open(path: string) {
  history.replaceState({ scroll: window.scrollY }, "");
  history.pushState(null, "", path);
  window.scrollTo(0, 0);
  await draw("enter");
}
window.addEventListener("popstate", async () => {
  const scroll = (history.state as { scroll?: number } | null)?.scroll ?? 0;
  await draw("enter");
  window.scrollTo(0, scroll);
});

const schoolLink = (target: EventTarget | null) => (target as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="/school"]') ?? null;
document.addEventListener("click", (event) => {
  const link = schoolLink(event.target);
  if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  void open(link.pathname);
});
for (const pointing of ["pointerover", "focusin"]) {
  document.addEventListener(pointing, (event) => {
    const link = schoolLink(event.target);
    const school = link && schools && currentSchool();
    if (school) placeAt(link.pathname).needs?.(shown).forEach((path) => clientOf(school.id).prefetch(path));
  });
}
// Someone else may have saved while this tab was away.
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && clients.forEach((client) => client.forget()));
// A tab left open overnight moves on to the new day.
let day = todayDate();
window.addEventListener("focus", () => {
  if (day === todayDate()) return;
  if (shown.date === day) shown.date = todayDate();
  day = todayDate();
  void draw();
});

startLanguage(() => void draw());
void loadSchools();
