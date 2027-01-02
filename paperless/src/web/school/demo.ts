/* A made-up school kept in memory, shown by the app's own sections. The tour plays on it, so it always looks and works like the app and never reaches the server. */
import { addDays, addMonths, firstDateOf, monthOf, today as todayDate, weekdayOf } from "../../school/calendar.ts";
import { translator, type Language } from "../../school/i18n.ts";
import type { AttendanceRecord } from "../../school/attendance.ts";
import type { AttendanceEntry } from "../../school/input.ts";
import type { StockEntry } from "../../school/meals/accounts.ts";
import { DEFAULT_NORMS } from "../../school/meals/defaultNorms.ts";
import type { MealNorms, WeekPlan } from "../../school/meals/norms.ts";
import { FACILITY_NAMES, PROFILE_FIELDS, type Facilities, type Profile, type StaffRole } from "../../school/profile.ts";
import { REPORTS } from "../../school/reports/catalog.ts";
import { reportContext, type ReportListing } from "../../school/reports/definition.ts";
import { changeDay, changeNorms, loadAttendance, loadMeals, markAttendance } from "../../school/service.ts";
import type { ClassRecord, DayChange, NormsRecord, School, SchoolRecords, StaffRecord, StockRecord } from "../../school/store.ts";
import { el, toast } from "../lib/ui.ts";
import { amounts } from "./amounts.ts";
import { dishes } from "./dishes.ts";
import { menu, menus } from "./menu.ts";
import { makePage, showing, type SchoolPage, type Section } from "./page.ts";
import { reports } from "./reports.ts";
import { settings } from "./settings.ts";
import { stock } from "./stock.ts";
import { today } from "./today.ts";

const SECTIONS = { today, meals: menu, menus, dishes, stock, amounts, reports, school: settings(null) } satisfies Record<string, Section>;
export type DemoSection = keyof typeof SECTIONS;

const ENROLLED = [24, 31, 28, 26];
let schoolCount = 0;

/** The part of SchoolRecords that the sections, accounts and reports work from. */
type Records = Pick<SchoolRecords, "school" | "users" | "staff" | "classes" | "updateClass" | "attendance" | "firstAttendanceDate" | "saveAttendance" | "clearAttendance" | "log" | "dayChanges" | "setDay" | "norms" | "setNorms" | "stockEntries" | "addStockEntry" | "updateStockEntry" | "removeStockEntry">;

/** Attendance is complete from the start of last month until the day before `unmarkedFrom`. */
function sampleRecords(id: string, date: string, unmarkedFrom: string, language: Language): Records {
  const isMarathi = language === "mr";
  const filled: Partial<Profile> = { udise: "27000000000", village: isMarathi ? "नमुना गाव" : "Sample village" };
  const school: School = {
    id,
    name: isMarathi ? "नमुना प्राथमिक शाळा" : "Sample Primary School",
    profile: Object.fromEntries(PROFILE_FIELDS.map((name) => [name, filled[name] ?? ""])) as Profile,
    facilities: Object.fromEntries(FACILITY_NAMES.map((name) => [name, null])) as Facilities,
  };
  const person = (role: StaffRole, name: string): StaffRecord => ({ id: role, name, role, designation: "", responsibilities: "", subjects: "", phone: "" });
  const staff = [person("headmaster", isMarathi ? "मुख्याध्यापक (नमुना)" : "Sample headmaster"), person("cook", isMarathi ? "स्वयंपाकी (नमुना)" : "Sample cook")];
  const classes = ENROLLED.map((enrolled, i): ClassRecord => ({ id: `class-${i + 1}`, grade: i + 1, section: "", enrolled, closedOn: null, teacherId: null }));

  const firstDate = firstDateOf(addMonths(monthOf(date), -1));
  const attendance = new Map<string, AttendanceRecord>();
  const keep = (record: AttendanceRecord) => attendance.set(`${record.date} ${record.classId}`, record);
  for (let day = firstDate, n = 0; day < unmarkedFrom; day = addDays(day, 1), n++) {
    if (weekdayOf(day) === 0) continue;
    classes.forEach(({ id: classId, enrolled }, i) => {
      const absent = (n + i) % 4;
      keep({ classId, date: day, enrolled, present: enrolled - absent, absent });
    });
  }
  const days = new Map<string, string | null>();
  // A third menu, so there is another one to select.
  const [first, second] = DEFAULT_NORMS.weekPlans as [WeekPlan, WeekPlan];
  const third = first.map((dish, i) => (i % 2 ? dish : second[i]!));
  const norms: NormsRecord[] = [{ fromMonth: monthOf(firstDate), norms: { ...DEFAULT_NORMS, weekPlans: [first, second, third] } }];
  const opening: StockEntry = {
    date: firstDate,
    classGroup: "1-5",
    kind: "opening",
    quantities: { rice: 420, soybean: 14, moongDal: 18, masoorDal: 16, matki: 22, moong: 15, chavli: 14, harbhara: 24, vatana: 30, jeera: 1, mohri: 1.5, halad: 1.5, mirchi: 9, oil: 32, salt: 10 },
  };
  let entries: StockRecord[] = [{ ...opening, id: "opening" }];
  const within = (from: string, to: string) => (record: { date: string }) => record.date >= from && record.date <= to;

  return {
    school: async () => school,
    users: async () => ["teacher@example.com"],
    staff: async () => staff,
    classes: async () => structuredClone(classes),
    updateClass: async (classId, input) => void Object.assign(classes.find((schoolClass) => schoolClass.id === classId)!, input),
    attendance: async (from, to) => [...attendance.values()].filter(within(from, to)),
    firstAttendanceDate: async () => firstDate,
    saveAttendance: async (record) => void keep(record),
    clearAttendance: async (classId, day) => void attendance.delete(`${day} ${classId}`),
    log: async () => {},
    dayChanges: async (from, to) => [...days].map(([day, dish]): DayChange => ({ date: day, dish })).filter(within(from, to)),
    setDay: async (day, dish) => void (dish === undefined ? days.delete(day) : days.set(day, dish)),
    norms: async () => norms.toSorted((a, b) => a.fromMonth.localeCompare(b.fromMonth)),
    setNorms: async (fromMonth, _before, next) => {
      const at = norms.findIndex((record) => record.fromMonth === fromMonth);
      if (at >= 0) norms.splice(at, 1);
      norms.push({ fromMonth, norms: next });
    },
    stockEntries: async (to) => entries.filter((entry) => entry.date <= to),
    addStockEntry: async (entry) => void entries.push({ ...entry, id: `entry-${entries.length}` }),
    updateStockEntry: async (entryId, entry) => void (entries = entries.map((old) => (old.id === entryId ? { ...entry, id: entryId } : old))),
    removeStockEntry: async (entryId) => void (entries = entries.filter((entry) => entry.id !== entryId)),
  };
}

/** Answers as the server does, from the same rules. */
function localApi(records: SchoolRecords, language: Language): Pick<SchoolPage, "get" | "send"> {
  const readers: Record<string, (query: URLSearchParams, name: string) => Promise<unknown>> = {
    attendance: (query) => loadAttendance(records, query.get("from")!, query.get("to")!),
    meals: (query) => loadMeals(records, query.get("month")!),
    activity: async () => ({ entries: [] }),
    reports: async (query, name) =>
      name
        ? { reports: await REPORTS[name]!.build(await reportContext(records, language), query.get("period")!) }
        : { reports: Object.entries(REPORTS).map(([key, { title, category, period }]): ReportListing => ({ name: key, title, category, period })) },
  };
  return {
    async get<T>(path: string) {
      const { pathname, searchParams } = new URL(path, "https://demo.invalid");
      const [, resource = "", name = ""] = pathname.split("/");
      return (await readers[resource]!(searchParams, name)) as T;
    },
    async send(method, path, body) {
      const [, resource, name = "", id = ""] = path.split("/");
      if (resource === "attendance") {
        const { date, entries } = body as { date: string; entries: { classId: string; present: number | null; absent: number | null }[] };
        await markAttendance(records, date, entries.map(({ classId, present, absent }): AttendanceEntry => ({ classId, counts: present === null || absent === null ? null : { present, absent } })));
      } else if (resource === "days") await changeDay(records, name, method === "DELETE" ? undefined : (body as { dish: string | null }).dish);
      else if (resource === "classes") await records.updateClass(name, body as Parameters<SchoolRecords["updateClass"]>[1]);
      else if (name === "norms") {
        const { month, norms, isOnlyThisMonth } = body as { month: string; norms: MealNorms; isOnlyThisMonth?: boolean };
        await changeNorms(records, month, norms, isOnlyThisMonth);
      } else if (method === "POST") await records.addStockEntry(body as StockEntry);
      else if (method === "PUT") await records.updateStockEntry(id, body as StockEntry);
      else await records.removeStockEntry(id);
    },
  };
}

/** Builds the app's page inside `screen`, header and all. Returns how to go to a section. */
export function startDemo(screen: HTMLElement, language: Language, isTodayMarked: boolean): (section: DemoSection) => Promise<void> {
  // Sundays are holidays, when there is nothing to fill in.
  const date = weekdayOf(todayDate()) === 0 ? addDays(todayDate(), -1) : todayDate();
  const id = `demo-${++schoolCount}`;
  const records = sampleRecords(id, date, isTodayMarked ? addDays(date, 1) : date, language) as SchoolRecords;
  const t = translator(language);

  const header = document.querySelector("header.top")!.cloneNode(true) as HTMLElement;
  for (const element of header.querySelectorAll("[id]")) {
    // The tour points at its own button; no other copy needs a name.
    if (element.id === "tour") element.setAttribute("data-demo", "tour");
    element.removeAttribute("id");
  }
  header.querySelector("details")?.removeAttribute("open");
  const main = el("main", "page");
  const view = el("div", "workspace");
  const message = el("div", "toast");
  message.hidden = true;
  main.append(view);
  screen.replaceChildren(header, main, message);

  const shown = showing(date, addMonths(monthOf(date), -1));
  const api = localApi(records, language);
  let current: DemoSection = "today";
  const draw = async () => {
    const data = { school: await records.school(), classes: await records.classes(), staff: await records.staff(), users: await records.users() };
    const page = makePage(data, {
      ...api,
      language,
      shown,
      draw,
      showAddress: () => {},
      url: () => "#",
      say: (text) => toast(text, "done", message),
    });
    const next = el("div", "workspace");
    await SECTIONS[current](page, next);
    view.replaceChildren(...next.childNodes);
    const nav = ["menus", "dishes", "stock", "amounts"].includes(current) ? "meals" : current;
    for (const link of header.querySelectorAll<HTMLElement>("[data-nav]")) {
      if (link.dataset.nav === nav) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  };
  return async (section) => {
    current = section;
    message.hidden = true;
    screen.scrollTop = 0;
    await draw();
  };
}
