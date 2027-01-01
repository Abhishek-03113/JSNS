/* What every school section works with: the open school, the language and the way to show and save things. */
import { formatDate } from "../../school/calendar.ts";
import { hasMessage, translator, type Language, type MessageKey, type Translate } from "../../school/i18n.ts";
import type { ClassRecord, School, StaffRecord } from "../../school/store.ts";
import { api, ApiError, el, toast } from "../lib/ui.ts";

export interface SchoolPage {
  language: Language;
  t: Translate;
  school: School;
  classes: ClassRecord[];
  staff: StaffRecord[];
  users: string[];
  get<T>(path: string): Promise<T>;
  /** Sends a change, says so, and shows the section again with fresh data. Errors reach the caller. */
  save(method: "POST" | "PUT" | "DELETE", path: string, body?: unknown, done?: MessageKey): Promise<void>;
  /** Draws the section again, after a filter such as the date has changed. */
  redraw(): void;
  /** Address of an API resource of this school, for links. */
  url(path: string): string;
}
/** A section draws itself into an empty element. */
export type Section = (page: SchoolPage, host: HTMLElement) => void | Promise<void>;

const LANGUAGE_KEY = "school.language";
export const storedLanguage = (): Language => (localStorage.getItem(LANGUAGE_KEY) === "en" ? "en" : "mr");
export const storeLanguage = (language: Language) => localStorage.setItem(LANGUAGE_KEY, language);

/** The server answers with a reason code; show it in the reader's language. */
export function errorText(error: unknown, t: Translate = translator(storedLanguage())): string {
  const key = error instanceof ApiError ? `error.${error.code}` : "";
  return hasMessage(key) ? t(key) : error instanceof ApiError && error.message ? error.message : t("error.generic");
}
export const errorField = (error: unknown) => (error instanceof ApiError ? ((error.details as { field?: string } | undefined)?.field ?? null) : null);

/** Runs an action from a button: one at a time, with any error shown as a toast. */
export async function run(button: HTMLButtonElement, action: () => Promise<void>) {
  button.disabled = true;
  try {
    await action();
  } catch (error) {
    toast(errorText(error));
  } finally {
    button.disabled = false;
  }
}

export function openPage(input: { id: string; language: Language; refresh: () => Promise<void> }) {
  const base = `/api/schools/${input.id}`;
  const t = translator(input.language);
  return api<Pick<SchoolPage, "school" | "classes" | "staff" | "users">>("GET", base).then(
    (data): SchoolPage => ({
      ...data,
      language: input.language,
      t,
      get: (path) => api("GET", base + path),
      async save(method, path, body, done = "state.saved") {
        await api(method, base + path, body);
        await input.refresh();
        toast(t(done));
      },
      redraw: () => void input.refresh(),
      url: (path) => base + path,
    }),
  );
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
}
export function table(columns: Column[], rows: { cells: Cell[]; isTotal?: boolean }[]): HTMLElement {
  const wrap = el("div", "table-wrap");
  const element = el("table", "data-table");
  const head = el("tr");
  for (const column of columns) {
    const th = el("th", column.isNumber ? "num" : undefined, column.label);
    th.scope = "col";
    head.append(th);
  }
  const thead = el("thead");
  thead.append(head);
  const body = el("tbody");
  for (const row of rows) {
    const tr = el("tr", row.isTotal ? "total" : undefined);
    row.cells.forEach((cell, i) => {
      const td = el("td", columns[i]?.isNumber ? "num" : undefined);
      td.append(cell instanceof Node ? cell : cell === null ? "–" : String(cell));
      tr.append(td);
    });
    body.append(tr);
  }
  element.append(thead, body);
  wrap.append(element);
  return wrap;
}

export const chip = (text: string, isWarning = false) => el("span", "chip" + (isWarning ? " warn" : ""), text);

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
