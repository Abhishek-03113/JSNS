/** What the mid-day meal scheme allows per child: food items, dishes, the weekly menus and the rates. */
import type { ByClassGroup } from "../attendance.ts";
import { firstDateOf, monthOf, weekdayOf } from "../calendar.ts";

/** In the order the registers list them. */
export const FOOD_ITEMS = ["rice", "soybean", "moongDal", "turDal", "masoorDal", "matki", "moong", "chavli", "harbhara", "vatana", "jeera", "mohri", "halad", "mirchi", "oil", "salt"] as const;
export type FoodItem = (typeof FOOD_ITEMS)[number];
/** The dal or pulse a dish is cooked with. */
export const PULSES = ["soybean", "moongDal", "turDal", "masoorDal", "matki", "moong", "chavli", "harbhara", "vatana"] as const satisfies FoodItem[];
/** Used in small amounts in every dish. */
export const SEASONINGS = ["jeera", "mohri", "halad", "mirchi", "oil", "salt"] as const satisfies FoodItem[];
/** Items left out are zero. */
export type Quantities = Partial<Record<FoodItem, number>>;

export interface Dish {
  name: string;
  /** Served alongside. */
  kheer: string;
  sprouts: string;
  gramsPerChild: ByClassGroup<Quantities>;
}
/** Dish names for Monday to Saturday. */
export type WeekPlan = string[];

/** A month touches at most six calendar weeks. */
export const WEEKS_IN_MONTH = 6;
/** Weeks 1, 3 and 5 follow the first plan, weeks 2, 4 and 6 the second. */
export const DEFAULT_WEEK_ORDER: number[] = [0, 1, 0, 1, 0, 1];

export interface MealNorms {
  /** Date the quantities came into force, printed on the registers. */
  effectiveFrom: string;
  dishes: Dish[];
  /** Grams per plate of each item, kept for the items no dish uses yet. Missing ones are the standard amounts. */
  allowance?: ByClassGroup<Quantities>;
  weekPlans: WeekPlan[];
  /** For each week of the month, the index of the plan it follows. */
  weekOrder: number[];
  /** Rupees per plate for fuel and vegetables. */
  costPerPlate: ByClassGroup<number>;
  /** Monthly honorarium per cook or helper, in rupees. */
  cookHonorarium: number;
}

/** Calendar week within the month; a new one starts every Sunday. */
export function weekOfMonth(date: string): number {
  const daysBefore = Number(date.slice(8)) - 1;
  return Math.floor((daysBefore + weekdayOf(firstDateOf(monthOf(date)))) / 7) + 1;
}

/** The dish planned for a date, or null on Sunday. */
export function plannedDish(norms: MealNorms, date: string): string | null {
  const weekday = weekdayOf(date);
  return weekday === 0 ? null : norms.weekPlans[norms.weekOrder[weekOfMonth(date) - 1]!]![weekday - 1]!;
}
