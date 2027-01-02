/* What every school section works with: the open school, what is on screen, and the way to read and save things. */
import type { ClassGroupKey } from "../../school/attendance.ts";
import { academicYearOf, formatDate, monthOf, today } from "../../school/calendar.ts";
import type { Language, MessageKey, Translate } from "../../school/i18n.ts";
import type { ReportPeriod } from "../../school/reports/definition.ts";
import type { ClassRecord, School, StaffRecord } from "../../school/store.ts";
import { translator } from "../../school/i18n.ts";

/** The day, month, class group and report periods on screen. Kept while moving between sections and through a refresh. */
export interface Shown {
  date: string;
  /** Shared by the menu, the stock and the amounts. */
  month: string;
  group: ClassGroupKey | null;
  periods: Record<ReportPeriod, string>;
}
export const showing = (date: string): Shown => ({ date, month: monthOf(date), group: null, periods: { date, month: monthOf(date), year: academicYearOf(date), now: "" } });

/** What to show instead. Periods not named stay. */
export type ShownChange = Partial<Omit<Shown, "periods">> & { periods?: Partial<Shown["periods"]> };

/** Which way new content comes in: another section rises, a later day or month comes from the right. */
export type Entrance = "enter" | "enter-next" | "enter-back";

export interface SchoolPage {
  school: School;
  classes: ClassRecord[];
  staff: StaffRecord[];
  users: string[];
  language: Language;
  t: Translate;
  shown: Shown;
  /** `signal` cancels this request alone. Leaving the page cancels them all. */
  get<T>(path: string, signal?: AbortSignal): Promise<T>;
  send(method: "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<void>;
  /** Sends one change, then shows the section with fresh data and says what was done. Errors reach the caller. */
  save(method: "POST" | "PUT" | "DELETE", path: string, body?: unknown, done?: MessageKey): Promise<void>;
  /** Shows the section with fresh data and says what was done. */
  refresh(done: MessageKey): Promise<void>;
  /** Shows the section again as things are now. */
  redraw(): void;
  /** Turns to another day, month, class group or report period. */
  look(change: ShownChange): void;
  /** The same for a link, which goes to its section by itself. */
  willShow(change: ShownChange): void;
  /** Puts the open part of a section in the address bar. */
  showAddress(path: string): void;
  /** Address of an API resource of this school, for links. */
  url(path: string): string;
}
/** A section draws itself into an empty element. */
export type Section = (page: SchoolPage, host: HTMLElement) => void | Promise<void>;
export type SchoolData = Pick<SchoolPage, "school" | "classes" | "staff" | "users">;

/** A page over the given data. It keeps the day and month it was made for, so what is saved from it can only go there. `draw` shows the section and `say` tells the user something was done. */
export function makePage(
  data: SchoolData,
  input: Pick<SchoolPage, "language" | "shown" | "get" | "send" | "showAddress" | "url"> & { draw: (entrance?: Entrance) => Promise<void>; say: (text: string) => void },
): SchoolPage {
  const { draw, say, shown: current, ...rest } = input;
  const t = translator(input.language);
  const refresh = async (done: MessageKey) => {
    await draw();
    say(t(done));
  };
  const willShow = ({ periods, ...change }: ShownChange) => {
    Object.assign(current, change);
    Object.assign(current.periods, periods);
  };
  return {
    ...data,
    ...rest,
    shown: structuredClone(current),
    willShow,
    t,
    refresh,
    async save(method, path, body, done = "state.saved") {
      await input.send(method, path, body);
      await refresh(done);
    },
    redraw: () => void draw(),
    look(change) {
      const before = change.date ? current.date : current.month;
      const after = change.date ?? change.month;
      willShow(change);
      void draw(after === undefined || after === before ? undefined : after > before ? "enter-next" : "enter-back");
    },
  };
}

export const classLabel = (schoolClass: { grade: number; section: string }) => [schoolClass.grade, schoolClass.section].filter(Boolean).join(" ");
export const closedLabel = (t: Translate, closedOn: string) => `${t("class.closed")} ${formatDate(closedOn)}`;

const SHOWN_KEY = "school.shown";
/** What was on screen earlier today in this tab. Another day starts at that day. */
export function restoreShown(): Shown {
  const fresh = showing(today());
  try {
    const { on, shown } = JSON.parse(sessionStorage.getItem(SHOWN_KEY) ?? "{}") as { on?: string; shown?: Shown };
    return on === today() && shown ? { ...fresh, ...shown } : fresh;
  } catch {
    return fresh;
  }
}
export function rememberShown(shown: Shown) {
  try {
    sessionStorage.setItem(SHOWN_KEY, JSON.stringify({ on: today(), shown }));
  } catch {
    // Only a convenience.
  }
}
