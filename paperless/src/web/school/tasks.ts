/* What is left to do and what is done, at the top of Today. */
import { CLASS_GROUP_KEYS, type DaySummary } from "../../school/attendance.ts";
import { today as todayDate } from "../../school/calendar.ts";
import { dayLabel } from "../../school/i18n.ts";
import { FOOD_ITEMS } from "../../school/meals/norms.ts";
import type { AttendanceView, MealView } from "../../school/service.ts";
import { button, linkTo } from "../ui/button.ts";
import { box, el, nest } from "../ui/dom.ts";
import { tick } from "../ui/icons.ts";
import { unsavedDays } from "./attendance.ts";
import type { SchoolPage } from "./page.ts";

interface Task {
  label: string;
  isDone?: boolean;
  /** Where it is done: an address, or a day to turn to. */
  href?: string;
  date?: string;
}
const isComplete = ({ totals: { school } }: DaySummary) => school.markedClasses >= school.expectedClasses;

function attendanceTasks(page: SchoolPage, view: AttendanceView): Task[] {
  const { t, language, shown } = page;
  const tasks: Task[] = [];
  const now = view.days.find((day) => day.date === todayDate());
  if (now && !now.isHoliday) tasks.push({ label: t("task.today"), isDone: isComplete(now), date: now.date });
  const unfinished = view.days.filter((day) => day.isDue && day.date < todayDate() && !isComplete(day));
  const next = unfinished.find((day) => day.date !== shown.date) ?? unfinished[0];
  if (next) tasks.push({ label: t("task.earlierDays", { count: unfinished.length }), date: next.date });
  for (const date of unsavedDays(page)) if (date !== shown.date) tasks.push({ label: t("task.unsaved", { date: dayLabel(language, date) }), date });
  return tasks;
}
function stockTasks({ t, school }: SchoolPage, { account }: MealView): Task[] {
  const groups = CLASS_GROUP_KEYS.map((group) => account.groups[group]);
  const isFilled = groups.some((group) => group.entries.length || Object.values(group.opening).some((quantity) => quantity !== 0));
  const short = isFilled ? FOOD_ITEMS.filter((item) => groups.some((group) => group.closing[item] < 0)) : [];
  return [
    ...(isFilled ? [] : [{ label: t("task.stock"), href: "/school/stock" }]),
    ...(short.length ? [{ label: t("task.shortage", { items: short.map((item) => t(`food.${item}`)).join(", ") }), href: "/school/stock" }] : []),
    ...(school.profile.udise ? [] : [{ label: t("task.udise"), href: "/school/profile" }]),
  ];
}

/** Attendance tasks show at once; the ones from the stock join when it has loaded. */
export function taskList(page: SchoolPage, view: AttendanceView, meals: Promise<MealView>): HTMLElement {
  const { t, shown } = page;
  const list = el("ul", "tasks");
  list.setAttribute("aria-label", t("task.title"));
  const draw = (tasks: Task[]) =>
    list.replaceChildren(
      ...tasks.map(({ label, isDone = false, href, date }) => {
        const isHere = date === shown.date;
        const line = href ? linkTo(label, href) : isHere ? el("span", undefined, label) : button(label, () => page.look({ date: date! }), { variant: "link" });
        return nest(el("li", isDone ? "task done" : "task"), isDone ? tick(true) : box("task-dot"), line, el("span", "sr-only", t(isDone ? "task.done" : "task.pending")));
      }),
    );
  const first = attendanceTasks(page, view);
  draw(first);
  meals.then(
    (loaded) => draw([...first, ...stockTasks(page, loaded)]),
    () => {},
  );
  return list;
}
