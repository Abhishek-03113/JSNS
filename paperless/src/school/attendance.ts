/** Class-level attendance and its totals. Pure functions shared by the server and the browser. */

/** The class groups attendance is added up for. Classes outside every group count in the school total only. */
export const CLASS_GROUPS = [
  { key: "1-5", from: 1, to: 5 },
  { key: "6-8", from: 6, to: 8 },
] as const;
export type ClassGroupKey = (typeof CLASS_GROUPS)[number]["key"];
export type Scope = ClassGroupKey | "school";
export const CLASS_GROUP_KEYS = CLASS_GROUPS.map((group) => group.key);
export const SCOPES: Scope[] = [...CLASS_GROUP_KEYS, "school"];

export type ByClassGroup<T> = Record<ClassGroupKey, T>;
type ByScope<T> = Record<Scope, T>;
export const byClassGroup = <T>(make: (key: ClassGroupKey) => T) => Object.fromEntries(CLASS_GROUP_KEYS.map((key) => [key, make(key)])) as ByClassGroup<T>;
const byScope = <T>(make: (scope: Scope) => T) => Object.fromEntries(SCOPES.map((scope) => [scope, make(scope)])) as ByScope<T>;

export const classGroupOf = (grade: number): ClassGroupKey | null => CLASS_GROUPS.find((group) => grade >= group.from && grade <= group.to)?.key ?? null;
const isInScope = (grade: number, scope: Scope) => scope === "school" || classGroupOf(grade) === scope;

export const MAX_GRADE = 12;
/** One class and section. A class without sections is one of these with an empty section. */
export interface SchoolClass {
  id: string;
  grade: number;
  section: string;
  enrolled: number;
  /** From this date on the class is no longer expected to mark attendance. */
  closedOn: string | null;
}
export interface AttendanceRecord {
  classId: string;
  date: string;
  enrolled: number;
  present: number;
  absent: number;
}

export interface DayTotals {
  /** Enrolled, present and absent in the classes that were marked. */
  enrolled: number;
  present: number;
  absent: number;
  /** Students in every class, marked or not. */
  strength: number;
  markedClasses: number;
  expectedClasses: number;
}
export interface DaySummary {
  date: string;
  isHoliday: boolean;
  /** Attendance is expected: a working day, not in the future, and not before the school's first record. */
  isDue: boolean;
  totals: ByScope<DayTotals>;
}
export interface PeriodTotals {
  enrolled: number;
  present: number;
  absent: number;
  markedDays: number;
  /** Class entries still missing on days attendance was due. */
  missingEntries: number;
}

/** null, never 0, when nothing was marked. */
export const attendancePercent = (totals: { present: number; enrolled: number }): number | null =>
  totals.enrolled ? Math.round((totals.present / totals.enrolled) * 10000) / 100 : null;

const isOpen = (schoolClass: SchoolClass, date: string) => !schoolClass.closedOn || schoolClass.closedOn > date;
const recordKey = (classId: string, date: string) => `${classId} ${date}`;

export function summariseDays(input: {
  classes: SchoolClass[];
  records: AttendanceRecord[];
  dates: string[];
  isHoliday: (date: string) => boolean;
  /** Date of the school's first attendance record. */
  firstRecordDate: string | null;
  today: string;
}): DaySummary[] {
  const records = new Map(input.records.map((record) => [recordKey(record.classId, record.date), record]));
  const classesInScope = byScope((scope) => input.classes.filter((c) => isInScope(c.grade, scope)));
  return input.dates.map((date) => {
    const isHoliday = input.isHoliday(date);
    return {
      date,
      isHoliday,
      isDue: !isHoliday && date <= input.today && input.firstRecordDate !== null && date >= input.firstRecordDate,
      totals: byScope((scope) => totalDay(classesInScope[scope], records, date)),
    };
  });
}

/** Each row is one class and section, so sections add up without double counting. */
function totalDay(classes: SchoolClass[], records: Map<string, AttendanceRecord>, date: string): DayTotals {
  const totals: DayTotals = { enrolled: 0, present: 0, absent: 0, strength: 0, markedClasses: 0, expectedClasses: 0 };
  for (const schoolClass of classes) {
    const record = records.get(recordKey(schoolClass.id, date));
    if (!record && !isOpen(schoolClass, date)) continue;
    totals.expectedClasses++;
    totals.strength += record?.enrolled ?? schoolClass.enrolled;
    if (!record) continue;
    totals.markedClasses++;
    totals.enrolled += record.enrolled;
    totals.present += record.present;
    totals.absent += record.absent;
  }
  return totals;
}

export function totalPeriod(days: DaySummary[], scope: Scope): PeriodTotals {
  const period: PeriodTotals = { enrolled: 0, present: 0, absent: 0, markedDays: 0, missingEntries: 0 };
  for (const day of days) {
    const totals = day.totals[scope];
    if (totals.markedClasses) period.markedDays++;
    if (day.isDue) period.missingEntries += totals.expectedClasses - totals.markedClasses;
    period.enrolled += totals.enrolled;
    period.present += totals.present;
    period.absent += totals.absent;
  }
  return period;
}
