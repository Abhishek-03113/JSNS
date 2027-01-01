/** What the mid-day meal scheme allows per child: food items, dishes, the fortnightly menu and the rates. */
import type { ByClassGroup } from "../attendance.ts";
import { firstDateOf, monthOf, weekdayOf } from "../calendar.ts";

/** In the order the registers list them. */
export const FOOD_ITEMS = ["rice", "soybean", "moongDal", "turDal", "masoorDal", "matki", "moong", "chavli", "harbhara", "vatana", "jeera", "mohri", "halad", "mirchi", "oil", "salt"] as const;
export type FoodItem = (typeof FOOD_ITEMS)[number];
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

export interface MealNorms {
  /** Date the quantities came into force, printed on the registers. */
  effectiveFrom: string;
  dishes: Dish[];
  /** Odd weeks of the month follow the first plan, even weeks the second. */
  weekPlans: [WeekPlan, WeekPlan];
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
  return weekday === 0 ? null : norms.weekPlans[weekOfMonth(date) % 2 ? 0 : 1][weekday - 1]!;
}
