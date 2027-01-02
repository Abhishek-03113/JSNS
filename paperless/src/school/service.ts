/** The rules that join stored records to the attendance and meal calculations. Used by the API and the reports. */
import { classGroupOf, summariseDays, type AttendanceRecord, type ClassGroupKey, type DaySummary } from "./attendance.ts";
import { addMonths, datesBetween, datesOfMonth, firstDateOf, lastDateOf, monthOf, today, weekdayOf } from "./calendar.ts";
import { schoolError, type AttendanceEntry } from "./input.ts";
import { closingOf, mealAccount, type MealAccount, type MealRecords } from "./meals/accounts.ts";
import { DEFAULT_NORMS } from "./meals/defaultNorms.ts";
import type { MealNorms } from "./meals/norms.ts";
import type { AttendanceChange, ClassRecord, DayChange, NormsRecord, SchoolRecords } from "./store.ts";

/** Sundays are holidays unless a dish was cooked; other days are working days unless marked otherwise. */
function holidayRule(changes: DayChange[]): (date: string) => boolean {
  const dishes = new Map(changes.map((change) => [change.date, change.dish]));
  return (date) => (dishes.has(date) ? dishes.get(date) === null : weekdayOf(date) === 0);
}

/** The norms in force in a month: the latest set on or before it. */
function normsIn(history: NormsRecord[], month: string): MealNorms {
  return history.findLast((record) => record.fromMonth <= month)?.norms ?? DEFAULT_NORMS;
}

export interface AttendanceView {
  classes: ClassRecord[];
  records: AttendanceRecord[];
  days: DaySummary[];
}
export async function loadAttendance(school: SchoolRecords, from: string, to: string): Promise<AttendanceView> {
  const { classes, records, changes, firstRecordDate } = await school.attendanceBook(from, to);
  const isHoliday = holidayRule(changes);
  return { classes, records, days: summariseDays({ classes, records, dates: datesBetween(from, to), isHoliday, firstRecordDate, today: today() }) };
}

export async function markAttendance(school: SchoolRecords, date: string, entries: AttendanceEntry[]) {
  if (date > today()) throw schoolError(422, "future_date", "date");
  if (holidayRule(await school.dayChanges(date, date))(date)) throw schoolError(409, "holiday", "date");
  const classes = new Map((await school.classes()).map((schoolClass) => [schoolClass.id, schoolClass]));
  const existing = new Map((await school.attendance(date, date)).map((record) => [record.classId, record]));
  const changes: AttendanceChange[] = [];
  for (const { classId, counts } of entries) {
    const schoolClass = classes.get(classId);
    if (!schoolClass) throw schoolError(404, "not_found");
    const before = existing.get(classId);
    if (!counts) {
      if (before) changes.push({ before, after: null });
      continue;
    }
    if (!before && schoolClass.closedOn && schoolClass.closedOn <= date) throw schoolError(409, "class_closed", classId);
    const enrolled = counts.present + counts.absent;
    // An old entry can be corrected against the strength it was recorded with.
    if (enrolled !== schoolClass.enrolled && enrolled !== before?.enrolled) throw schoolError(422, "total_mismatch", classId);
    const record = { classId, date, enrolled, ...counts };
    if (before && before.enrolled === enrolled && before.present === counts.present) continue;
    changes.push({ before: before ?? null, after: record });
  }
  if (changes.length) await school.changeAttendance(changes);
}

/** Sets what a day was: a dish, a holiday (null), or as planned (undefined). */
export async function changeDay(school: SchoolRecords, date: string, dish: string | null | undefined) {
  const isHoliday = holidayRule(dish === undefined ? [] : [{ date, dish }])(date);
  if (isHoliday && (await school.attendance(date, date)).length) throw schoolError(409, "has_attendance", "dish");
  if (dish && !normsIn(await school.norms(), monthOf(date)).dishes.some((known) => known.name === dish)) throw schoolError(422, "unknown_dish", "dish");
  await school.setDay(date, dish);
}

/**
 * Changes the norms for one month, or from a month on. Whatever later months have of their own stays, apart
 * from the parts changed here. Dishes already cooked in the month must stay on the list.
 */
export async function changeNorms(school: SchoolRecords, month: string, norms: MealNorms, isOnlyThisMonth = false) {
  const history = await school.norms();
  const before = normsIn(history, month);
  const later = history.filter((record) => record.fromMonth > month);
  const nextMonth = addMonths(month, 1);
  const lastDate = isOnlyThisMonth ? lastDateOf(month) : later[0] ? lastDateOf(addMonths(later[0].fromMonth, -1)) : "2099-12-31";
  const known = new Set(norms.dishes.map((dish) => dish.name));
  const cooked = await school.dayChanges(firstDateOf(month), lastDate);
  if (cooked.some((change) => change.dish !== null && !known.has(change.dish))) throw schoolError(409, "dish_in_use", "dishes");
  await school.setNorms(month, before, norms);
  if (!isOnlyThisMonth) for (const record of later) await school.setNorms(record.fromMonth, record.norms, carryForward(before, norms, record.norms));
  else if (later[0]?.fromMonth !== nextMonth) await school.setNorms(nextMonth, norms, before);
}

/** Puts what changed between two norms into those of a later month, which keeps any dish only it has. */
export function carryForward(before: MealNorms, after: MealNorms, later: MealNorms): MealNorms {
  const isChanged = (key: keyof MealNorms) => JSON.stringify(before[key]) !== JSON.stringify(after[key]);
  const isMenuChanged = isChanged("weekPlans") || isChanged("weekOrder");
  const [first, second] = isChanged("dishes") ? [after.dishes, later.dishes] : [later.dishes, isMenuChanged ? after.dishes : []];
  const known = new Set(first.map((dish) => dish.name));
  const allowance = isChanged("allowance") ? after.allowance : later.allowance;
  return {
    ...(allowance && { allowance }),
    effectiveFrom: isChanged("effectiveFrom") ? after.effectiveFrom : later.effectiveFrom,
    dishes: [...first, ...second.filter((dish) => !known.has(dish.name))],
    weekPlans: isMenuChanged ? after.weekPlans : later.weekPlans,
    weekOrder: isMenuChanged ? after.weekOrder : later.weekOrder,
    costPerPlate: isChanged("costPerPlate") ? after.costPerPlate : later.costPerPlate,
    cookHonorarium: isChanged("cookHonorarium") ? after.cookHonorarium : later.cookHonorarium,
  };
}

export interface MealView {
  account: MealAccount;
  /** Class entries missing from the attendance the plates are counted from. */
  missingEntries: Record<ClassGroupKey, number>;
}
export async function loadMeals(school: SchoolRecords, month: string): Promise<MealView> {
  const { classes, records, changes, firstRecordDate, earlier, stockEntries, norms, balance, epoch } = await school.mealBook(firstDateOf(month), lastDateOf(month));
  const days = summariseDays({ classes, records, dates: datesOfMonth(month), isHoliday: holidayRule(changes), firstRecordDate, today: today() });

  const dishes = new Map(changes.map((change) => [change.date, change.dish]));
  const groupOfClass = new Map(classes.map((schoolClass) => [schoolClass.id, classGroupOf(schoolClass.grade)]));
  const present = new Map<string, number>();
  const count = (date: string, group: ClassGroupKey | null | undefined, children: number) => present.set(`${date} ${group}`, (present.get(`${date} ${group}`) ?? 0) + children);
  for (const day of earlier) count(day.date, classGroupOf(day.grade), day.present);
  for (const record of records) count(record.date, groupOfClass.get(record.classId), record.present);

  const book: Omit<MealRecords, "firstMonth"> = {
    stockEntries,
    normsFor: (of) => normsIn(norms, of),
    dishChangeOn: (date) => dishes.get(date),
    presentOn: (date, group) => present.get(`${date} ${group}`) ?? null,
    strengthIn: (of, group) => strengthIn(classes, records, of, group),
  };
  // Earlier months only matter for the balance they leave behind, which is kept for the next time.
  const firstMonth = balance ? addMonths(balance.month, 1) : [firstDateOf(month), stockEntries[0]?.date, firstRecordDate].filter((date) => date != null).map(monthOf).sort()[0]!;
  const previous = addMonths(month, -1);
  let carried = balance?.closing;
  if (firstMonth < month) {
    carried = closingOf(mealAccount({ ...book, firstMonth, carried }, previous));
    // A month still going on changes every day.
    if (previous < monthOf(today())) await school.keepBalance(previous, carried, epoch);
  }
  const account = mealAccount({ ...book, firstMonth: month, carried }, month);
  const missing = (group: ClassGroupKey) => days.filter((day) => day.isDue).reduce((sum, { totals }) => sum + totals[group].expectedClasses - totals[group].markedClasses, 0);
  return { account, missingEntries: { "1-5": missing("1-5"), "6-8": missing("6-8") } };
}

/** The month's highest strength of each class, as recorded; classes not marked yet count at today's strength. */
function strengthIn(classes: ClassRecord[], records: AttendanceRecord[], month: string, group: ClassGroupKey): number {
  const highest = new Map<string, number>();
  for (const record of records) if (monthOf(record.date) === month) highest.set(record.classId, Math.max(record.enrolled, highest.get(record.classId) ?? 0));
  return classes
    .filter((schoolClass) => classGroupOf(schoolClass.grade) === group && (highest.has(schoolClass.id) || !schoolClass.closedOn || schoolClass.closedOn > firstDateOf(month)))
    .reduce((sum, schoolClass) => sum + (highest.get(schoolClass.id) ?? schoolClass.enrolled), 0);
}
