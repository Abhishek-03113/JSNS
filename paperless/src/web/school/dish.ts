/* Choosing what a day was: as the menu says, another dish, or a holiday. Saved at once. */
import type { MealNorms } from "../../school/meals/norms.ts";
import { run, selectInput, type SchoolPage } from "./page.ts";

const HOLIDAY = "holiday:";
const PLANNED = "planned:";

export interface DayChoice {
  date: string;
  planned: string | null;
  dish: string | null;
  isChanged: boolean;
}

export function dishSelect(page: SchoolPage, norms: MealNorms, day: DayChoice): HTMLSelectElement {
  const { t } = page;
  const options = [
    { value: PLANNED, label: `${t("meals.followPlan")}: ${day.planned ?? t("state.holiday")}` },
    ...(day.planned === null ? [] : [{ value: HOLIDAY, label: t("state.holiday") }]),
    ...norms.dishes.filter((dish) => dish.name !== day.planned).map((dish) => ({ value: dish.name, label: dish.name })),
  ];
  const before = !day.isChanged || day.dish === day.planned ? PLANNED : (day.dish ?? HOLIDAY);
  const select = selectInput(options, before);
  select.classList.add("ready");
  select.dataset.key = "dish";
  select.onchange = () =>
    run(select, async () => {
      const path = `/days/${day.date}`;
      try {
        if (select.value === PLANNED) await page.save("DELETE", path);
        else await page.save("PUT", path, { dish: select.value === HOLIDAY ? null : select.value });
      } catch (error) {
        select.value = before;
        throw error;
      }
    });
  return select;
}
