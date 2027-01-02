/** Turns request data into domain values, or throws a 422 that says which field is wrong and why. */
import { AppError } from "../errors.ts";
import { CLASS_GROUP_KEYS, MAX_GRADE, byClassGroup, type ClassGroupKey } from "./attendance.ts";
import { firstDateOf, isAcademicYear, isDate, isMonth, monthOf } from "./calendar.ts";
import { translate, type Language, type MessageKey } from "./i18n.ts";
import { STOCK_ENTRY_KINDS, type StockEntry } from "./meals/accounts.ts";
import { DEFAULT_WEEK_ORDER, FOOD_ITEMS, WEEKS_IN_MONTH, type Dish, type MealNorms, type Quantities, type WeekPlan } from "./meals/norms.ts";
import { FACILITIES, FACILITY_NAMES, PROFILE_FIELDS, STAFF_ROLES, type Facilities, type Facility, type Profile, type StaffMember } from "./profile.ts";

/** Why a value was refused; the page shows `error.<reason>` in the reader's language. */
export type Reason = MessageKey extends infer K ? (K extends `error.${infer R}` ? R : never) : never;

export function schoolError(status: number, reason: Reason, field?: string): AppError {
  return new AppError(status, reason, translate("en", `error.${reason}`), field ? { field } : undefined);
}
const invalid = (field: string, reason: Reason) => schoolError(422, reason, field);

type Body = Record<string, unknown>;
const asBody = (value: unknown, field: string): Body => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid(field, "invalid");
  return value as Body;
};
const asList = (value: unknown, field: string, max: number): unknown[] => {
  if (!Array.isArray(value) || value.length > max) throw invalid(field, "invalid");
  return value;
};

const MAX_QUANTITY = 100_000;
const MAX_STUDENTS = 2000;

function text(body: Body, field: string, options: { required?: boolean; max?: number } = {}): string {
  const value = body[field] ?? "";
  if (typeof value !== "string") throw invalid(field, "invalid");
  const trimmed = value.trim();
  if (options.required && !trimmed) throw invalid(field, "required");
  if (trimmed.length > (options.max ?? 200)) throw invalid(field, "too_long");
  return trimmed;
}
function oneOf<T extends string>(body: Body, field: string, options: readonly T[]): T {
  const found = options.find((option) => option === body[field]);
  if (!found) throw invalid(field, "invalid");
  return found;
}
function wholeNumber(value: unknown, field: string, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value)) throw invalid(field, "whole_number");
  if (value < 0) throw invalid(field, "negative");
  if (value > max) throw invalid(field, "too_large");
  return value;
}
function amount(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw invalid(field, "number");
  if (value < 0) throw invalid(field, "negative");
  if (value > MAX_QUANTITY) throw invalid(field, "too_large");
  return value;
}
const phone = (body: Body): string => {
  const value = text(body, "phone", { max: 20 });
  if (value && !/^\+?[\d\s-]{6,20}$/.test(value)) throw invalid("phone", "phone");
  return value;
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** An id that can't exist is simply not found. */
export function parseId(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) throw schoolError(404, "not_found");
  return value;
}
/** An id the sender made up for something new, so that sending it again after a lost answer doesn't add it twice. */
export const parseNewId = (body: { id?: unknown }): string => (body.id === undefined ? crypto.randomUUID() : parseId(body.id));
export const parseDate = (value: unknown, field = "date"): string => {
  if (!isDate(value)) throw invalid(field, "date");
  return value;
};
export const parseMonth = (value: unknown): string => {
  if (!isMonth(value)) throw invalid("month", "month");
  return value;
};
export const parseAcademicYear = (value: unknown): string => {
  if (!isAcademicYear(value)) throw invalid("year", "year");
  return value;
};
export const parseLanguage = (value: unknown): Language => (value === "en" ? "en" : "mr");

export function parseEmail(body: Body): string {
  const email = text(body, "email", { required: true }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw invalid("email", "email");
  return email;
}

export interface SchoolInput {
  name: string;
  profile: Profile;
  facilities: Facilities;
}
export function parseSchool(body: Body): SchoolInput {
  const profile = asBody(body.profile ?? {}, "profile");
  const facilities = asBody(body.facilities ?? {}, "facilities");
  if (profile.email) parseEmail(profile);
  return {
    name: text(body, "name", { required: true }),
    profile: { ...(Object.fromEntries(PROFILE_FIELDS.map((field) => [field, text(profile, field)])) as Profile), phone: phone(profile) },
    facilities: Object.fromEntries(FACILITY_NAMES.map((name) => [name, parseFacility(facilities, name)])) as Facilities,
  };
}
function parseFacility(body: Body, name: Facility): number | boolean | string | null {
  const value = body[name] ?? null;
  if (value === null || value === "") return null;
  switch (FACILITIES[name]) {
    case "count":
      return wholeNumber(value, name, 1000);
    case "yesNo":
      if (typeof value !== "boolean") throw invalid(name, "invalid");
      return value;
    case "text":
      return text(body, name, { max: 1000 });
  }
}

export const parseStaffMember = (body: Body): StaffMember => ({
  name: text(body, "name", { required: true }),
  role: oneOf(body, "role", STAFF_ROLES),
  designation: text(body, "designation"),
  responsibilities: text(body, "responsibilities", { max: 500 }),
  subjects: text(body, "subjects"),
  phone: phone(body),
});

export interface ClassInput {
  grade: number;
  section: string;
  enrolled: number;
  teacherId: string | null;
}
export function parseClass(body: Body): ClassInput {
  const grade = wholeNumber(body.grade, "grade", MAX_GRADE);
  if (grade < 1) throw invalid("grade", "invalid");
  return {
    grade,
    section: text(body, "section", { max: 20 }),
    enrolled: wholeNumber(body.enrolled, "enrolled", MAX_STUDENTS),
    teacherId: body.teacherId ? parseId(body.teacherId) : null,
  };
}

export function parseClasses(body: Body): { id: string; input: ClassInput }[] {
  const classes = asList(body.classes, "classes", 60).map((entry) => asBody(entry, "classes")).map((entry) => ({ id: parseNewId(entry), input: parseClass(entry) }));
  if (!classes.length) throw invalid("classes", "required");
  return classes;
}

/** `counts: null` clears a class's entry for the day. */
export interface AttendanceEntry {
  classId: string;
  counts: { present: number; absent: number } | null;
}
export function parseAttendance(body: Body): { date: string; entries: AttendanceEntry[] } {
  const entries = asList(body.entries, "entries", 100).map((value): AttendanceEntry => {
    const entry = asBody(value, "entries");
    const classId = parseId(entry.classId);
    if (entry.present === null && entry.absent === null) return { classId, counts: null };
    return { classId, counts: { present: wholeNumber(entry.present, "present", MAX_STUDENTS), absent: wholeNumber(entry.absent, "absent", MAX_STUDENTS) } };
  });
  if (!entries.length) throw invalid("entries", "required");
  if (new Set(entries.map((entry) => entry.classId)).size < entries.length) throw invalid("entries", "duplicate");
  return { date: parseDate(body.date), entries };
}

/** The dish cooked on a day; null is a holiday. */
export const parseDishChange = (body: Body): string | null => (body.dish === null ? null : text(body, "dish", { required: true }));

function parseQuantities(value: unknown, field: string): Quantities {
  const body = asBody(value, field);
  const given = FOOD_ITEMS.filter((item) => body[item] != null).map((item) => [item, amount(body[item], item)] as const);
  return Object.fromEntries(given.filter(([, quantity]) => quantity > 0));
}

export function parseStockEntry(body: Body): StockEntry {
  const kind = oneOf(body, "kind", STOCK_ENTRY_KINDS);
  const date = parseDate(body.date);
  const quantities = parseQuantities(body.quantities, "quantities");
  // A counted opening balance may truly be zero; the other kinds say nothing when empty.
  if (kind !== "opening" && !Object.keys(quantities).length) throw invalid("quantities", "required");
  const isMonthly = kind === "opening" || kind === "requested";
  return { kind, date: isMonthly ? firstDateOf(monthOf(date)) : date, classGroup: oneOf(body, "classGroup", CLASS_GROUP_KEYS), quantities };
}

function parseAllowance(value: unknown) {
  const allowance = asBody(value, "allowance");
  return byClassGroup((group) => parseQuantities(allowance[group], "allowance"));
}

export function parseNorms(value: unknown): MealNorms {
  const body = asBody(value, "norms");
  const dishes = asList(body.dishes, "dishes", 60).map((entry): Dish => {
    const dish = asBody(entry, "dishes");
    const grams = asBody(dish.gramsPerChild, "gramsPerChild");
    return {
      name: text(dish, "name", { required: true, max: 80 }),
      kheer: text(dish, "kheer", { max: 80 }),
      sprouts: text(dish, "sprouts", { max: 80 }),
      gramsPerChild: byClassGroup((group) => parseQuantities(grams[group], "gramsPerChild")),
    };
  });
  const names = new Set(dishes.map((dish) => dish.name));
  if (names.size < dishes.length) throw invalid("dishes", "duplicate");
  const weekPlans = asList(body.weekPlans, "weekPlans", WEEKS_IN_MONTH).map((plan): WeekPlan => {
    const days = asList(plan, "weekPlans", 6);
    if (days.length !== 6) throw invalid("weekPlans", "invalid");
    return days.map((name) => {
      if (typeof name !== "string" || !names.has(name)) throw invalid("weekPlans", "unknown_dish");
      return name;
    });
  });
  if (!weekPlans.length) throw invalid("weekPlans", "invalid");
  const weekOrder = asList(body.weekOrder ?? DEFAULT_WEEK_ORDER, "weekOrder", WEEKS_IN_MONTH).map((plan) => {
    if (!Number.isInteger(plan) || !weekPlans[plan as number]) throw invalid("weekOrder", "invalid");
    return plan as number;
  });
  if (weekOrder.length !== WEEKS_IN_MONTH) throw invalid("weekOrder", "invalid");
  const cost = asBody(body.costPerPlate, "costPerPlate");
  return {
    effectiveFrom: parseDate(body.effectiveFrom, "effectiveFrom"),
    dishes,
    ...(body.allowance == null ? {} : { allowance: parseAllowance(body.allowance) }),
    weekPlans,
    weekOrder,
    costPerPlate: byClassGroup((group: ClassGroupKey) => amount(cost[group], "costPerPlate")),
    cookHonorarium: amount(body.cookHonorarium, "cookHonorarium"),
  };
}
