/* One day: how many came, and the meal worked out from it. */
import { classGroupOf, type ByClassGroup } from "../../school/attendance.ts";
import { addDays, monthOf, today as todayDate, weekdayOf } from "../../school/calendar.ts";
import { dayLabel, weekdayLabel } from "../../school/i18n.ts";
import type { AttendanceView, MealView } from "../../school/service.ts";
import { button } from "../ui/button.ts";
import { box, el, row } from "../ui/dom.ts";
import { dateInput } from "../ui/field.ts";
import { hint, panel, split } from "../ui/layout.ts";
import { run } from "../ui/save.ts";
import { attendanceSheet } from "./attendance.ts";
import { dayMeal } from "./dayMeal.ts";
import type { Section, SchoolPage } from "./page.ts";
import { taskList } from "./tasks.ts";
import { tipFor } from "./tip.ts";

/** How far back unfinished days are looked for. */
const DAYS_BACK = 30;
/** The last month in one request, so turning between days needs no other. */
export function attendancePath(date: string): string {
  const back = addDays(todayDate(), -DAYS_BACK);
  return date < back ? `/attendance?from=${date}&to=${date}` : `/attendance?from=${back}&to=${todayDate()}`;
}

export const today: Section = async (page, host) => {
  const { date } = page.shown;
  const view = await page.get<AttendanceView>(attendancePath(date));
  const day = view.days.find((candidate) => candidate.date === date)!;
  const meals = page.get<MealView>(`/meals?month=${monthOf(date)}`);
  const meal = dayMeal(page, meals, day.isHoliday);
  const showPlates = (countOf: (isIn: (grade: number) => boolean) => number | null) => {
    const plates: ByClassGroup<number> = { "1-5": countOf((grade) => classGroupOf(grade) === "1-5") ?? 0, "6-8": countOf((grade) => classGroupOf(grade) === "6-8") ?? 0 };
    meal.showPlates(countOf(() => true) === null ? null : plates);
  };
  host.append(
    dayHead(page),
    ...[tipFor(page, "today")].filter((tip) => tip !== null),
    taskList(page, view, meals),
    split(day.isHoliday ? [holidayNotice(page)] : attendanceSheet(page, view, showPlates), [meal.element]),
  );
};

function dayHead({ t, language, shown: { date }, look }: SchoolPage): HTMLElement {
  const goTo = (next: string) => next <= todayDate() && look({ date: next });
  return box(
    "page-head",
    row(
      el("h1", "page-title", `${weekdayLabel(language, weekdayOf(date))}, ${dayLabel(language, date)}`),
      button("‹", () => goTo(addDays(date, -1)), { describe: t("today.previous"), key: "day back" }),
      button("›", () => goTo(addDays(date, 1)), { describe: t("today.next"), key: "day next", isDisabled: date >= todayDate() }),
      dateInput(date, goTo, { max: todayDate(), describe: t("attendance.date"), isReady: true, key: "day" }),
    ),
  );
}

function holidayNotice(page: SchoolPage): HTMLElement {
  const { t, shown } = page;
  if (weekdayOf(shown.date) === 0) return panel(t("state.holiday"), hint(t("today.sundayHint")));
  return panel(t("state.holiday"), hint(t("attendance.holidayHint")), button(t("attendance.makeWorking"), (self) => void run(self, () => page.save("DELETE", `/days/${shown.date}`))));
}
