/* The day's meal: the dish, and the plates, stock and cost it comes to. */
import { CLASS_GROUP_KEYS, type ByClassGroup, type ClassGroupKey } from "../../school/attendance.ts";
import { roundNoise } from "../../school/meals/accounts.ts";
import { FOOD_ITEMS, SEASONINGS, weekOfMonth, type FoodItem } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import { box, el, setFigure, type Content } from "../ui/dom.ts";
import { chip, disclosure, fact, headRow, hint, panel } from "../ui/layout.ts";
import { loadInto, skeletonWord } from "../ui/loading.ts";
import { dishSelect } from "./dayDish.ts";
import type { SchoolPage } from "./page.ts";

const number = (amount: number, digits: number) => amount.toLocaleString("en-IN", { maximumFractionDigits: digits });

/** Its labels show at once; the figures wait for the menu. */
export function dayMeal(page: SchoolPage, meals: Promise<MealView>, isHoliday: boolean): { element: HTMLElement; showPlates(plates: ByClassGroup<number> | null): void } {
  const { t } = page;
  const { date } = page.shown;
  const body = box("facts");
  let plates: ByClassGroup<number> | null = null;
  let update = () => {};
  let request: Promise<MealView> | null = meals;

  const build = async (): Promise<Node[]> => {
    // The first answer is shared with the task list. Trying again asks anew.
    const first = request;
    request = null;
    const { account } = await (first ?? page.get<MealView>(`/meals?month=${date.slice(0, 7)}`));
    const { norms } = account;
    const meal = account.days.find((candidate) => candidate.date === date)!;
    const label = headRow(el("span", "stat-label", t("meals.cooked")), meal.isChanged ? chip(t("today.changedDay"), "done") : chip(t("today.fromMenu", { week: weekOfMonth(date) })));
    const choose = box("field", label, dishSelect(page, norms, { date, planned: meal.plannedDish, dish: meal.dish, isChanged: meal.isChanged }));

    const grams = norms.dishes.find((dish) => dish.name === meal.dish)?.gramsPerChild;
    if (!grams || isHoliday) return [choose];
    const items = FOOD_ITEMS.filter((item) => !(SEASONINGS as readonly FoodItem[]).includes(item) && CLASS_GROUP_KEYS.some((group) => grams[group][item]));
    const total = (of: (group: ClassGroupKey) => number) => roundNoise(CLASS_GROUP_KEYS.reduce((sum, group) => sum + of(group) * (plates?.[group] ?? 0), 0));
    const figures: { label: string; text: () => string; cell: HTMLElement }[] = [
      { label: t("today.plates"), text: () => String(total(() => 1)), cell: el("span") },
      ...items.map((item) => ({ label: t("today.itemUsed", { item: t(`food.${item}`) }), text: () => `${number(total((group) => (grams[group][item] ?? 0) / 1000), 3)} ${t("meals.kgShort")}`, cell: el("span") })),
      { label: t("meals.cost"), text: () => number(total((group) => norms.costPerPlate[group]), 2), cell: el("span") },
    ];
    const steps = box("rows");
    const how = disclosure(t("today.how"), steps);
    update = () => {
      for (const { cell, text } of figures) setFigure(cell, plates ? text() : "–");
      how.hidden = !plates;
      const [main] = items;
      steps.replaceChildren(
        ...CLASS_GROUP_KEYS.filter((group) => main && plates?.[group]).map((group) => hint(t("today.howText", { item: t(`food.${main!}`), group: t(`attendance.${group}`), plates: plates![group], grams: grams[group][main!] ?? 0 }))),
      );
    };
    update();
    return [choose, ...figures.map(({ label, cell }) => fact(label, cell)), how];
  };
  const placeholder: HTMLElement[] = [fact(t("today.plates"), skeletonWord()), fact(t("meals.cost"), skeletonWord())];
  void loadInto(body, placeholder, build);
  const content: Content[] = [hint(t("today.mealHint")), body];
  return {
    element: panel(t("today.meal"), ...content),
    showPlates(next) {
      plates = next;
      update();
    },
  };
}
