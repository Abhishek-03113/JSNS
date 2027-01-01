/** Dates are "YYYY-MM-DD" strings, months "YYYY-MM" and academic years "2026-27". Pure, no time zones. */

const DAY_MS = 86_400_000;
const utc = (date: string) => new Date(date + "T00:00:00Z");

export const isDate = (value: unknown): value is string =>
  typeof value === "string" && /^(19|20)\d\d-\d\d-\d\d$/.test(value) && !Number.isNaN(+utc(value)) && utc(value).toISOString().startsWith(value);
export const isMonth = (value: unknown): value is string => typeof value === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(value);
export const isAcademicYear = (value: unknown): value is string =>
  typeof value === "string" && /^20\d\d-\d\d$/.test(value) && (Number(value.slice(0, 4)) + 1) % 100 === Number(value.slice(5));

/** Today in India, whatever the server's time zone. */
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export const monthOf = (date: string) => date.slice(0, 7);
/** 0 is Sunday. */
export const weekdayOf = (date: string) => utc(date).getUTCDay();
export const addDays = (date: string, days: number) => new Date(+utc(date) + days * DAY_MS).toISOString().slice(0, 10);

export function addMonths(month: string, count: number): string {
  const months = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 + count;
  return `${Math.floor(months / 12)}-${String((months % 12) + 1).padStart(2, "0")}`;
}

export function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
}
export const firstDateOf = (month: string) => month + "-01";
export const lastDateOf = (month: string) => addDays(firstDateOf(addMonths(month, 1)), -1);
export const datesOfMonth = (month: string) => datesBetween(firstDateOf(month), lastDateOf(month));

/** Years run April to March, the month order of the school's registers. */
export function academicYearOf(date: string): string {
  const start = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0);
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}
export const monthsOfYear = (year: string) => Array.from({ length: 12 }, (_, i) => addMonths(year.slice(0, 4) + "-04", i));

export const formatDate = (date: string) => date.split("-").reverse().join("/");
