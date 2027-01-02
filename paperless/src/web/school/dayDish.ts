/* Choosing what one day was: as the menu says, another dish, or a holiday. Saved at once. */
import { weekdayOf } from "../../school/calendar.ts";
import { dayLabel, weekdayLabel } from "../../school/i18n.ts";
import type { MealNorms } from "../../school/meals/norms.ts";
import { openDialog } from "../ui/dialog.ts";
import { el } from "../ui/dom.ts";
import { selectInput, type Option } from "../ui/field.ts";
import { choice } from "../ui/layout.ts";
import { run } from "../ui/save.ts";
import type { SchoolPage } from "./page.ts";

const HOLIDAY = "holiday:";
const PLANNED = "planned:";

export interface DayChoice {
  date: string;
  /** What the menu says. null is a holiday. */
  planned: string | null;
  dish: string | null;
  isChanged: boolean;
}

function optionsOf({ t }: SchoolPage, norms: MealNorms, day: DayChoice): { options: Option[]; current: string } {
  return {
    options: [
      { value: PLANNED, label: `${t("meals.followPlan")}: ${day.planned ?? t("state.holiday")}` },
      ...(day.planned === null ? [] : [{ value: HOLIDAY, label: t("state.holiday") }]),
      ...norms.dishes.filter((dish) => dish.name !== day.planned).map((dish) => ({ value: dish.name, label: dish.name })),
    ],
    current: !day.isChanged || day.dish === day.planned ? PLANNED : (day.dish ?? HOLIDAY),
  };
}
function saveDay(page: SchoolPage, date: string, value: string): Promise<void> {
  const path = `/days/${date}`;
  return value === PLANNED ? page.save("DELETE", path) : page.save("PUT", path, { dish: value === HOLIDAY ? null : value });
}

export function dishSelect(page: SchoolPage, norms: MealNorms, day: DayChoice): HTMLSelectElement {
  const { options, current } = optionsOf(page, norms, day);
  const select = selectInput(
    options,
    current,
    async (value) => {
      if (!(await run(select, () => saveDay(page, day.date, value)))) select.value = current;
    },
    { key: "dish", isReady: true },
  );
  return select;
}

/** The same choice for a day pressed in the calendar. */
export function openDayDialog(page: SchoolPage, norms: MealNorms, day: DayChoice) {
  const { language } = page;
  const { options, current } = optionsOf(page, norms, day);
  const choices = el("fieldset", "choices");
  const dialog = openDialog({ title: `${weekdayLabel(language, weekdayOf(day.date))}, ${dayLabel(language, day.date)}`, content: [choices] });
  for (const { value, label } of options) {
    const option = choice({
      group: "day",
      value,
      label,
      isChecked: value === current,
      onPick: async () => {
        const control = option.querySelector("input")!;
        choices.disabled = true;
        if (await run(control, () => saveDay(page, day.date, value))) return dialog.close();
        choices.disabled = false;
        choices.querySelector<HTMLInputElement>(`[data-key="day ${CSS.escape(current)}"]`)!.checked = true;
      },
    });
    choices.append(option);
  }
}
