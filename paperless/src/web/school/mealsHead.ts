/* Heading of the meal pages: the links between them and the month they show. */
import { box, el, row } from "../ui/dom.ts";
import { dateInput } from "../ui/field.ts";
import { tabs } from "../ui/layout.ts";
import type { Language, MessageKey } from "../../school/i18n.ts";
import type { MealNorms } from "../../school/meals/norms.ts";
import type { SchoolPage } from "./page.ts";

const MEAL_PAGES = { meals: "nav.meals", dishes: "nav.dishes", stock: "nav.stock", amounts: "nav.amounts" } as const satisfies Record<string, MessageKey>;
/** What the weekly menus are called. */
export const MENU_LETTERS: Record<Language, string[]> = { en: ["A", "B", "C", "D", "E", "F"], mr: ["अ", "ब", "क", "ड", "इ", "फ"] };

export function mealsHead({ t, shown, look }: SchoolPage, current: keyof typeof MEAL_PAGES): HTMLElement {
  const pages = Object.entries(MEAL_PAGES).map(([key, label]) => ({ key, label: t(label), href: `/school/${key}` }));
  return box(
    "page-head",
    row(
      el("h1", "page-title", t("shell.meals")),
      tabs(t("shell.meals"), pages, current),
      dateInput(shown.month, (month) => look({ month }), { type: "month", describe: t("attendance.month"), isReady: true, key: "month" }),
    ),
  );
}

/** Dishes, amounts and rates are saved from the month on screen. */
export const saveNorms = (page: SchoolPage, norms: MealNorms) => page.save("PUT", "/meals/norms", { month: page.shown.month, norms });
