/**
 * Mid-day meal accounts for a month: dish and attendance give each day's use of every item, which
 * gives the stock, the cost and the closing balance carried into the next month.
 */
import { byClassGroup, type ByClassGroup, type ClassGroupKey } from "../attendance.ts";
import { addMonths, datesOfMonth, monthOf } from "../calendar.ts";
import { FOOD_ITEMS, plannedDish, type FoodItem, type MealNorms, type Quantities } from "./norms.ts";

/**
 * opening: a counted balance that replaces the one carried into its month.
 * requested: what the school asks for next month; it doesn't change the stock.
 */
export const STOCK_ENTRY_KINDS = ["opening", "received", "purchased", "spoiled", "requested"] as const;
export type StockEntryKind = (typeof STOCK_ENTRY_KINDS)[number];
/** One dated entry in the store room book, in kilograms. */
export interface StockEntry {
  date: string;
  classGroup: ClassGroupKey;
  kind: StockEntryKind;
  quantities: Quantities;
}

/** Every item has a quantity. */
export type ItemTotals = Record<FoodItem, number>;

export interface MealDay {
  date: string;
  /** null is a holiday. */
  plannedDish: string | null;
  dish: string | null;
  /** Set for this day, whatever the menu says. */
  isChanged: boolean;
}
export interface DayUse {
  /** Children present, each served one plate. null when attendance wasn't marked. */
  present: number | null;
  /** null on a holiday. */
  used: ItemTotals | null;
  cost: number | null;
  riceBook: { opening: number; received: number; issued: number; balance: number };
}
export interface GroupAccount {
  strength: number;
  days: DayUse[];
  entries: StockEntry[];
  opening: ItemTotals;
  received: ItemTotals;
  purchased: ItemTotals;
  spoiled: ItemTotals;
  /** Opening plus received and purchased, less spoiled. */
  available: ItemTotals;
  used: ItemTotals;
  closing: ItemTotals;
  requested: ItemTotals;
  plates: number;
  cookedDays: number;
  /** Whole rupees. */
  cost: number;
}
export interface MealAccount {
  month: string;
  norms: MealNorms;
  days: MealDay[];
  workingDays: number;
  groups: ByClassGroup<GroupAccount>;
}

/**
 * Raise it when the same records would give another closing balance: a change to the calculation here, to
 * DEFAULT_NORMS or to the class groups. Stored balances of an older version are then ignored.
 */
export const BALANCE_VERSION = 1;
export type Balance = ByClassGroup<ItemTotals>;
export const closingOf = (account: MealAccount): Balance => byClassGroup((group) => account.groups[group].closing);

/** What the accounts are worked out from. */
export interface MealRecords {
  /** The month to start from: the earliest with any stock or attendance, or the one after `carried`. */
  firstMonth: string;
  /** The balance at the start of the first month, when it is known. */
  carried?: Balance;
  stockEntries: StockEntry[];
  normsFor(month: string): MealNorms;
  /** undefined when the plan was followed, null for a holiday. */
  dishChangeOn(date: string): string | null | undefined;
  presentOn(date: string, group: ClassGroupKey): number | null;
  strengthIn(month: string, group: ClassGroupKey): number;
}

const itemTotals = (quantity: (item: FoodItem) => number) => Object.fromEntries(FOOD_ITEMS.map((item) => [item, quantity(item)])) as ItemTotals;
const NOTHING = itemTotals(() => 0);
/** Removes binary noise such as 0.1 + 0.2. Registers show at most 5 decimals. */
export const roundNoise = (n: number) => Math.round(n * 1e8) / 1e8 || 0;

/** Works out a month, carrying balances forward from the first month on record. */
export function mealAccount(records: MealRecords, month: string): MealAccount {
  let opening = records.carried ?? byClassGroup(() => NOTHING);
  for (let current = records.firstMonth < month ? records.firstMonth : month; ; current = addMonths(current, 1)) {
    const account = accountMonth(records, current, opening);
    if (current === month) return account;
    opening = closingOf(account);
  }
}

function accountMonth(records: MealRecords, month: string, carried: Balance): MealAccount {
  const norms = records.normsFor(month);
  const days = datesOfMonth(month).map((date): MealDay => {
    const planned = plannedDish(norms, date);
    const change = records.dishChangeOn(date);
    return { date, plannedDish: planned, dish: change === undefined ? planned : change, isChanged: change !== undefined };
  });
  return {
    month,
    norms,
    days,
    workingDays: days.filter((day) => day.dish !== null).length,
    groups: byClassGroup((group) => accountGroup({ records, month, group, norms, days, carried: carried[group] })),
  };
}

function accountGroup(input: { records: MealRecords; month: string; group: ClassGroupKey; norms: MealNorms; days: MealDay[]; carried: ItemTotals }): GroupAccount {
  const { records, month, group, norms } = input;
  const gramsByDish = new Map(norms.dishes.map((dish) => [dish.name, dish.gramsPerChild[group]]));
  const entries = records.stockEntries.filter((entry) => entry.classGroup === group && monthOf(entry.date) === month);
  const ofKind = (kind: StockEntryKind) => entries.filter((entry) => entry.kind === kind);
  const totalOf = (kind: StockEntryKind) => itemTotals((item) => roundNoise(sum(ofKind(kind), (entry) => entry.quantities[item] ?? 0)));
  const opening = ofKind("opening").length ? totalOf("opening") : input.carried;

  let riceBalance = opening.rice;
  const days = input.days.map(({ date, dish }): DayUse => {
    const present = records.presentOn(date, group);
    const plates = present ?? 0;
    const grams = dish === null ? null : (gramsByDish.get(dish) ?? {});
    const used = grams && itemTotals((item) => roundNoise(((grams[item] ?? 0) * plates) / 1000));
    const riceMoved = (kind: StockEntryKind) => sum(ofKind(kind), (entry) => (entry.date === date ? (entry.quantities.rice ?? 0) : 0));
    const riceBook = {
      opening: riceBalance,
      received: roundNoise(riceMoved("received") + riceMoved("purchased")),
      issued: roundNoise((used?.rice ?? 0) + riceMoved("spoiled")),
      balance: 0,
    };
    riceBalance = riceBook.balance = roundNoise(riceBook.opening + riceBook.received - riceBook.issued);
    return { present, used, cost: dish === null ? null : roundNoise(norms.costPerPlate[group] * plates), riceBook };
  });

  const received = totalOf("received");
  const purchased = totalOf("purchased");
  const spoiled = totalOf("spoiled");
  const available = itemTotals((item) => roundNoise(opening[item] + received[item] + purchased[item] - spoiled[item]));
  const used = itemTotals((item) => roundNoise(sum(days, (day) => day.used?.[item] ?? 0)));
  return {
    strength: records.strengthIn(month, group),
    days,
    entries,
    opening,
    received,
    purchased,
    spoiled,
    available,
    used,
    closing: itemTotals((item) => roundNoise(available[item] - used[item])),
    requested: totalOf("requested"),
    plates: sum(days, (day) => day.present ?? 0),
    cookedDays: days.filter((day) => day.present).length,
    cost: Math.round(roundNoise(sum(days, (day) => day.cost ?? 0))),
  };
}

const sum = <T>(list: T[], amount: (entry: T) => number) => list.reduce((total, entry) => total + amount(entry), 0);
