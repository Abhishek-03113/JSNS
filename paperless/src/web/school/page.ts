/* What every school section works with: the open school, the language and the way to show and save things. */
import { academicYearOf, formatDate, monthOf, today } from "../../school/calendar.ts";
import { hasMessage, translator, type Language, type MessageKey, type Translate } from "../../school/i18n.ts";
import type { ReportPeriod } from "../../school/reports/definition.ts";
import type { ClassRecord, School, StaffRecord } from "../../school/store.ts";
import { storedLanguage } from "../lib/language.ts";
import { api, ApiError, el, toast } from "../lib/ui.ts";

/** The day, month and report periods on screen. Kept while moving between sections. */
export interface Shown {
  date: string;
  /** Shared by the menu, the grain stock and the amounts. */
  month: string;
  periods: Record<ReportPeriod, string>;
}
export const showing = (date: string, reportMonth = monthOf(date)): Shown => ({ date, month: monthOf(date), periods: { date, month: reportMonth, year: academicYearOf(date), now: "" } });
const shownNow = showing(today());

export interface SchoolPage {
  shown: Shown;
  language: Language;
  t: Translate;
  school: School;
  classes: ClassRecord[];
  staff: StaffRecord[];
  users: string[];
  get<T>(path: string): Promise<T>;
  send(method: "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<void>;
  /** Shows the section again with fresh data and says what was done. */
  refresh(done: MessageKey): Promise<void>;
  /** Sends one change, then refreshes. Errors reach the caller. */
  save(method: "POST" | "PUT" | "DELETE", path: string, body?: unknown, done?: MessageKey): Promise<void>;
  /** Draws the section again, after a filter such as the date has changed. */
  redraw(): void;
  /** Puts the open part of a section in the address bar. */
  showAddress(path: string): void;
  /** Address of an API resource of this school, for links. */
  url(path: string): string;
}
/** A section draws itself into an empty element. */
export type Section = (page: SchoolPage, host: HTMLElement) => void | Promise<void>;

/** The server answers with a reason code; show it in the reader's language. */
export function errorText(error: unknown, t: Translate = translator(storedLanguage())): string {
  const key = error instanceof ApiError ? `error.${error.code}` : "";
  return hasMessage(key) ? t(key) : error instanceof ApiError && error.message ? error.message : t("error.generic");
}
export const errorField = (error: unknown) => (error instanceof ApiError ? ((error.details as { field?: string } | undefined)?.field ?? null) : null);

/** Runs an action from a control: one at a time, with any error shown as a toast. */
export async function run(button: HTMLButtonElement | HTMLSelectElement, action: () => Promise<void>) {
  button.disabled = true;
  try {
    await action();
  } catch (error) {
    toast(errorText(error));
  } finally {
    button.disabled = false;
  }
}

export type SchoolData = Pick<SchoolPage, "school" | "classes" | "staff" | "users">;
/** A page over the given data. `draw` shows the section again and `say` tells the user something was done. */
export function makePage(data: SchoolData, input: Pick<SchoolPage, "language" | "shown" | "get" | "send" | "showAddress" | "url"> & { draw: () => Promise<void>; say: (text: string) => void }): SchoolPage {
  const { draw, say, ...rest } = input;
  const t = translator(input.language);
  const refresh = async (done: MessageKey) => {
    await draw();
    say(t(done));
  };
  return {
    ...data,
    ...rest,
    t,
    refresh,
    async save(method, path, body, done = "state.saved") {
      await input.send(method, path, body);
      await refresh(done);
    },
    redraw: () => void draw(),
  };
}

export async function openPage(input: { id: string; language: Language; refresh: () => Promise<void> }): Promise<SchoolPage> {
  const base = `/api/schools/${input.id}`;
  return makePage(await api<SchoolData>("GET", base), {
    language: input.language,
    shown: shownNow,
    get: (path) => api("GET", base + path),
    send: (method, path, body) => api(method, base + path, body),
    showAddress: (path) => history.replaceState(null, "", path),
    url: (path) => base + path,
    draw: input.refresh,
    say: (text) => toast(text, "done"),
  });
}

/** Replaces what an element shows, keeping the keyboard on the control with the same `data-key`. */
export function show(host: HTMLElement, ...content: (HTMLElement | string)[]) {
  const key = (document.activeElement as HTMLElement | null)?.dataset.key;
  host.replaceChildren(...content);
  if (key) host.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
}

// Building blocks

export function button(label: string, onClick: (self: HTMLButtonElement) => void, style = "btn btn-secondary"): HTMLButtonElement {
  const b = el("button", style, label);
  b.type = "button";
  b.onclick = () => onClick(b);
  return b;
}

export function panel(title?: string): HTMLElement {
  const section = el("section", "panel section");
  if (title) section.append(el("h2", undefined, title));
  return section;
}

export function pageHead(title: string, ...actions: HTMLElement[]): HTMLElement {
  const head = el("div", "page-head");
  const side = el("div", "row");
  side.append(...actions);
  head.append(el("h1", "page-title", title), side);
  return head;
}

export type Cell = string | number | null | Node;
export interface Column {
  label: string;
  isNumber?: boolean;
  /** The user types in this column. */
  isFill?: boolean;
  /** Left out on phones. */
  isDetail?: boolean;
}
const columnClass = (column?: Column) => [column?.isNumber && "num", column?.isFill && "fill", column?.isDetail && "detail"].filter(Boolean).join(" ") || undefined;
export function table(columns: Column[], rows: { cells: Cell[]; isTotal?: boolean }[]): HTMLElement {
  const wrap = el("div", "table-wrap");
  const element = el("table", "data-table");
  const head = el("tr");
  for (const column of columns) {
    const th = el("th", columnClass(column), column.label);
    th.scope = "col";
    head.append(th);
  }
  const thead = el("thead");
  thead.append(head);
  const body = el("tbody");
  for (const row of rows) {
    const tr = el("tr", row.isTotal ? "total" : undefined);
    row.cells.forEach((cell, i) => {
      const td = el("td", columnClass(columns[i]));
      td.append(cell instanceof Node ? cell : cell === null ? "–" : String(cell));
      tr.append(td);
    });
    body.append(tr);
  }
  element.append(thead, body);
  wrap.append(element);
  return wrap;
}

export const chip = (text: string, tone: "" | "warn" | "done" = "") => el("span", "chip " + tone, text);

/** What the three looks of a value mean. */
export function valueKey(t: Translate): HTMLElement {
  const key = el("div", "key");
  const entry = (sample: HTMLElement, message: MessageKey) => {
    sample.setAttribute("aria-hidden", "true");
    const item = el("span");
    item.append(sample, t(message));
    return item;
  };
  key.append(entry(el("i"), "key.fill"), entry(el("b", undefined, "24"), "key.auto"), entry(el("i", "ready"), "key.ready"));
  return key;
}

/** What the weekly menus are called. */
export const MENU_LETTERS: Record<Language, string[]> = { en: ["A", "B", "C", "D", "E", "F"], mr: ["अ", "ब", "क", "ड", "इ", "फ"] };

const MEAL_PAGES = { meals: "nav.meals", recipes: "nav.recipes", stock: "nav.stock", amounts: "nav.amounts" } as const satisfies Record<string, MessageKey>;
/** Heading of the meal pages: the links between them and the month they show. */
export function mealsHead(page: SchoolPage, current: keyof typeof MEAL_PAGES): HTMLElement {
  const { t } = page;
  const tabs = el("nav", "tabs");
  tabs.setAttribute("aria-label", t("shell.meals"));
  for (const [name, label] of Object.entries(MEAL_PAGES)) {
    const link = el("a", "tab", t(label));
    link.href = `/school/${name}`;
    if (name === current) link.setAttribute("aria-current", "page");
    tabs.append(link);
  }
  const month = dateInput(page.shown.month, (value) => {
    page.shown.month = value;
    page.redraw();
  }, "month");
  month.setAttribute("aria-label", t("attendance.month"));
  month.classList.add("ready");
  const head = el("div", "page-head");
  const title = el("div", "row");
  title.append(el("h1", "page-title", t("shell.meals")), tabs, month);
  head.append(title, valueKey(t));
  return head;
}

/** A panel that opens on request. */
export function disclosure(summary: string, ...content: HTMLElement[]): HTMLDetailsElement {
  const box = el("details", "more plain");
  box.append(el("summary", undefined, summary), ...content);
  return box;
}

/** A labelled control in a row of filters. */
export function labelled(label: string, control: HTMLElement): HTMLElement {
  const field = el("label", "filter");
  field.append(el("span", "stat-label", label), control);
  return field;
}

export function dateInput(value: string, onChange: (value: string) => void, type: "date" | "month" = "date"): HTMLInputElement {
  const control = el("input", "input");
  control.type = type;
  control.value = value;
  control.onchange = () => control.value && onChange(control.value);
  return control;
}

export function selectInput(options: { value: string; label: string }[], value: string, onChange?: (value: string) => void): HTMLSelectElement {
  const control = el("select", "input");
  for (const option of options) control.append(new Option(option.label, option.value, false, option.value === value));
  if (onChange) control.onchange = () => onChange(control.value);
  return control;
}

export const classLabel = (schoolClass: { grade: number; section: string }) => [schoolClass.grade, schoolClass.section].filter(Boolean).join(" ");
export const closedLabel = (t: Translate, closedOn: string) => `${t("class.closed")} ${formatDate(closedOn)}`;
