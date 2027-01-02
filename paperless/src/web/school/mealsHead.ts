/* Heading of the meal pages: the links between them and the month they show. */
import { box, row } from "../ui/dom.ts";
import { datePicker } from "../ui/datePicker.ts";
import { hiddenTitle, tabs } from "../ui/layout.ts";
import type { Language, MessageKey } from "../../school/i18n.ts";
import type { MealNorms } from "../../school/meals/norms.ts";
import type { SchoolPage } from "./page.ts";

/** The main menu opens the first one. Its address is in header.html. */
const MEAL_PAGES = { stock: "nav.stock", meals: "nav.meals", dishes: "nav.dishes", amounts: "nav.amounts" } as const satisfies Record<string, MessageKey>;
/** What the weekly menus are called. */
export const MENU_LETTERS: Record<Language, string[]> = { en: ["A", "B", "C", "D", "E", "F"], mr: ["अ", "ब", "क", "ड", "इ", "फ"] };

export function mealsHead({ t, shown, look }: SchoolPage, current: keyof typeof MEAL_PAGES): HTMLElement {
  const pages = Object.entries(MEAL_PAGES).map(([key, label]) => ({ key, label: t(label), href: `/school/${key}` }));
  return box(
    "page-head",
    row(
      hiddenTitle(t("shell.meals")),
      tabs(t("shell.meals"), pages, current),
      datePicker(shown.month, (month) => look({ month }), { unit: "month", describe: t("attendance.month"), key: "month", hasSteps: true }),
    ),
  );
}

/** Dishes, amounts and rates are saved from the month on screen. */
export const saveNorms = (page: SchoolPage, norms: MealNorms) => page.save("PUT", "/meals/norms", { month: page.shown.month, norms });
