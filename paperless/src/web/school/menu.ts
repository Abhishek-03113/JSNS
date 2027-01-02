/* Menus. The school makes its weekly menus once (A to F) and then selects which one each week of the month follows. */
import { CLASS_GROUP_KEYS } from "../../school/attendance.ts";
import { datesOfMonth, weekdayOf } from "../../school/calendar.ts";
import { dayLabel, monthLabel, shortWeekdayLabel, weekdayLabel, type Language } from "../../school/i18n.ts";
import { DEFAULT_NORMS } from "../../school/meals/defaultNorms.ts";
import { plannedDish, weekOfMonth, WEEKS_IN_MONTH, type MealNorms, type WeekPlan } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import { el } from "../lib/ui.ts";
import { dishSelect } from "./dish.ts";
import { button, mealsHead, MENU_LETTERS, panel, run, selectInput, show, table, type SchoolPage, type Section } from "./page.ts";

type Pattern = "two" | "same" | "each" | "pick";
const MONDAY_TO_SATURDAY = [1, 2, 3, 4, 5, 6];

interface Draft {
  weekPlans: WeekPlan[];
  weekOrder: number[];
  /** The way of repeating that was chosen, which stays chosen even while the weeks also match another. */
  pattern: Pattern | null;
  /** How many menus there were before "each week" added copies, which go again if another way is chosen. */
  ownCount: number | null;
  isOnlyThisMonth: boolean;
}
/** Menus changed but not saved, by school and month. Shared by the two pages. */
const drafts = new Map<string, Draft>();
let selectedDate: string | null = null;

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function patternOf({ weekOrder, pattern }: Draft): Pattern {
  if (pattern) return pattern;
  const count = new Set(weekOrder).size;
  if (count === 1) return "same";
  if (count === WEEKS_IN_MONTH) return "each";
  return weekOrder.every((plan, i) => plan === weekOrder[i % 2]) ? "two" : "pick";
}

/** Makes sure a menu exists: the ready-made one when its dishes are known, otherwise a copy of an earlier menu. */
function addMenusUpTo(draft: Draft, index: number, norms: MealNorms) {
  const known = new Set(norms.dishes.map((dish) => dish.name));
  while (draft.weekPlans.length <= index) {
    const at = draft.weekPlans.length;
    const ready = DEFAULT_NORMS.weekPlans[at];
    draft.weekPlans.push([...(ready?.every((name) => known.has(name)) ? ready : draft.weekPlans[at % Math.min(2, at)]!)]);
  }
}

/** `month` selects menus for the weeks. `library` is where the menus are made. */
const menuPage = (view: "month" | "library"): Section => async (page, host) => {
  const { t, language } = page;
  const { month } = page.shown;
  const { account, missingEntries } = await page.get<MealView>(`/meals?month=${month}`);
  const { norms } = account;
  const key = `${page.school.id} ${month}`;
  const fresh = (): Draft => ({ weekPlans: structuredClone(norms.weekPlans), weekOrder: [...norms.weekOrder], pattern: null, ownCount: null, isOnlyThisMonth: false });
  let draft = drafts.get(key) ?? fresh();
  const menuName = (index: number) => t("menu.menu", { letter: MENU_LETTERS[language][index]! });
  const menuOptions = () => draft.weekPlans.map((_, index) => ({ value: String(index), label: menuName(index) }));
  const weeksOf = (index: number) => draft.weekOrder.flatMap((plan, i) => (plan === index ? [i + 1] : []));
  const weeksLabel = (weeks: number[]) => (weeks.length === WEEKS_IN_MONTH ? t("menu.everyWeek") : weeks.length === 1 ? t("menu.week", { week: weeks[0]! }) : t("menu.weeks", { weeks: weeks.join(", ") }));

  const body = el("div", "workspace");
  const change = (edit: (next: Draft) => void) => {
    edit(draft);
    if (isSame([draft.weekPlans, draft.weekOrder], [norms.weekPlans, norms.weekOrder])) drafts.delete(key);
    else drafts.set(key, draft);
    draw();
  };
  const usePattern = (pattern: Pattern) =>
    change((next) => {
      next.pattern = pattern;
      const [first, second = next.weekPlans.findIndex((_, index) => index !== first)] = [...new Set(next.weekOrder)] as [number, number?];
      if (pattern === "same") next.weekOrder = Array<number>(WEEKS_IN_MONTH).fill(first);
      if (pattern === "two") {
        addMenusUpTo(next, 1, norms);
        next.weekOrder = next.weekOrder.map((_, i) => (i % 2 ? (second < 0 ? 1 : second) : first));
      }
      if (pattern === "each") {
        next.ownCount ??= next.weekPlans.length;
        addMenusUpTo(next, WEEKS_IN_MONTH - 1, norms);
        next.weekOrder = next.weekOrder.map((_, i) => i);
      } else if (next.ownCount !== null && Math.max(...next.weekOrder) < next.ownCount) {
        next.weekPlans.length = next.ownCount;
        next.ownCount = null;
      }
    });

  const canReset = DEFAULT_NORMS.weekPlans.flat().every((name) => norms.dishes.some((dish) => dish.name === name));
  const readyCount = DEFAULT_NORMS.weekPlans.length;
  const isReadyMade = () => isSame([draft.weekPlans.slice(0, readyCount), draft.weekOrder], [DEFAULT_NORMS.weekPlans, DEFAULT_NORMS.weekOrder]);

  function patternChoice(): HTMLElement {
    const box = panel();
    const choices = el("fieldset", "choices");
    choices.append(el("legend", undefined, t("menu.repeat")));
    const current = patternOf(draft);
    for (const pattern of ["two", "same", "each", "pick"] as const) choices.append(choice("pattern", pattern, t(`menu.${pattern}`), t(`menu.${pattern}Hint`), pattern === current, () => usePattern(pattern)));
    box.append(choices);
    if (!isReadyMade() && canReset) {
      box.append(
        button(
          t("menu.backToReady"),
          () =>
            change((next) => {
              next.weekPlans = [...structuredClone(DEFAULT_NORMS.weekPlans), ...next.weekPlans.slice(readyCount)];
              next.weekOrder = [...DEFAULT_NORMS.weekOrder];
              next.pattern = null;
            }),
          "link",
        ),
      );
    }
    return box;
  }

  function calendar(): HTMLElement {
    const preview: MealNorms = { ...norms, ...draft };
    const box = el("div", "calendar");
    const names = el("div", "week week-head");
    names.append(el("span"), ...[0, ...MONDAY_TO_SATURDAY].map((weekday) => el("span", undefined, shortWeekdayLabel(language, weekday))));
    box.append(names);
    const weeks = Map.groupBy(datesOfMonth(month), weekOfMonth);
    for (const [week, dates] of weeks) {
      const row = el("div", "week");
      const pick = el("label", "week-pick", t("menu.week", { week }));
      const select = selectInput(menuOptions(), String(draft.weekOrder[week - 1]), (value) =>
        change((next) => {
          next.weekOrder[week - 1] = Number(value);
          next.pattern = "pick";
        }),
      );
      select.classList.add("ready");
      select.dataset.key = `week ${week}`;
      pick.append(select);
      row.append(pick);
      for (let weekday = 0; weekday < weekdayOf(dates[0]!); weekday++) row.append(el("span", "day-blank"));
      for (const date of dates) row.append(dayCell(date, preview));
      box.append(row);
    }
    return box;
  }

  const dayOf = (date: string, preview: MealNorms) => {
    const index = Number(date.slice(8)) - 1;
    const day = account.days[index]!;
    const planned = plannedDish(preview, date);
    const plates = CLASS_GROUP_KEYS.reduce((sum, group) => sum + (account.groups[group].days[index]!.present ?? 0), 0);
    return { date, planned, dish: day.isChanged ? day.dish : planned, isChanged: day.isChanged, plates };
  };

  function dayCell(date: string, preview: MealNorms): HTMLElement {
    const day = dayOf(date, preview);
    const cell = button("", () => {
      selectedDate = selectedDate === date ? null : date;
      draw();
    }, "day");
    cell.dataset.key = date;
    cell.classList.toggle("is-changed", day.isChanged);
    cell.classList.toggle("is-off", day.dish === null && !day.isChanged);
    cell.setAttribute("aria-pressed", String(selectedDate === date));
    const number = el("b", undefined, String(Number(date.slice(8))));
    number.append(el("span", "weekday", ` ${shortWeekdayLabel(language, weekdayOf(date))}`));
    if (day.isChanged) number.append(" ", el("em", undefined, t("menu.changed")));
    cell.append(number, el("span", undefined, day.dish ?? t("state.holiday")));
    if (day.plates) cell.append(el("small", "num", t("menu.plates", { count: day.plates })));
    return cell;
  }

  function dayEditor(): HTMLElement[] {
    if (!selectedDate?.startsWith(month)) return [];
    const box = panel();
    const field = el("label", "field", "");
    field.append(el("b", "section-title", t("menu.onlyDay", { date: `${weekdayLabel(language, weekdayOf(selectedDate))}, ${dayLabel(language, selectedDate)}` })), dishSelect(page, norms, dayOf(selectedDate, { ...norms, ...draft })));
    box.append(
      field,
      button(t("action.done"), () => {
        selectedDate = null;
        draw();
      }, "link"),
    );
    return [box];
  }

  /** The menus this month follows. Two in turn, or one for every week, are selected here; other weeks are selected in the calendar. */
  function selectedMenus(): HTMLElement {
    const cards = el("div", "menus");
    const pattern = patternOf(draft);
    const slots = pattern === "two" ? [0, 1].map((turn) => draft.weekOrder.flatMap((_, i) => (i % 2 === turn ? [i + 1] : []))) : [...new Set(draft.weekOrder)].sort().map(weeksOf);
    for (const weeks of slots) {
      const index = draft.weekOrder[weeks[0]! - 1]!;
      const card = panel();
      const head = el("div", "field-head");
      if (pattern === "two" || pattern === "same") {
        const select = selectInput(menuOptions(), String(index), (value) =>
          change((next) => {
            for (const week of weeks) next.weekOrder[week - 1] = Number(value);
            next.pattern = pattern;
          }),
        );
        select.classList.add("ready", "menu-select");
        select.dataset.key = `slot ${weeks[0]}`;
        select.setAttribute("aria-label", `${t("menu.select")}, ${weeksLabel(weeks)}`);
        head.append(el("h3", "section-title", weeksLabel(weeks)), select);
      } else head.append(el("h3", "section-title", menuName(index)), el("span", "hint", weeksLabel(weeks)));
      card.append(head);
      for (const weekday of MONDAY_TO_SATURDAY) {
        const row = el("div", "menu-row", weekdayLabel(language, weekday));
        row.append(el("span", "menu-dish", draft.weekPlans[index]![weekday - 1]));
        card.append(row);
      }
      cards.append(card);
    }
    return cards;
  }

  /** Every menu the school has made, whether or not a week follows it. */
  function library(): HTMLElement {
    const cards = el("div", "menus");
    const names = norms.dishes.map((dish) => ({ value: dish.name, label: dish.name }));
    draft.weekPlans.forEach((plan, index) => {
      const card = panel();
      const weeks = weeksOf(index);
      const head = el("div", "field-head");
      head.append(el("h3", "section-title", menuName(index)));
      if (weeks.length) head.append(el("span", "hint", weeksLabel(weeks)));
      else {
        const remove = button(t("action.remove"), () =>
          change((next) => {
            next.ownCount = null;
            next.weekPlans.splice(index, 1);
            next.weekOrder = next.weekOrder.map((at) => (at > index ? at - 1 : at));
          }), "link");
        remove.setAttribute("aria-label", `${t("action.remove")}, ${menuName(index)}`);
        head.append(remove);
      }
      card.append(head);
      for (const weekday of MONDAY_TO_SATURDAY) {
        const row = el("label", "menu-row", weekdayLabel(language, weekday));
        const select = selectInput(names, plan[weekday - 1]!, (value) => change((next) => (next.weekPlans[index]![weekday - 1] = value)));
        select.classList.add("ready");
        select.dataset.key = `menu ${index} ${weekday}`;
        row.append(select);
        card.append(row);
      }
      cards.append(card);
    });
    return cards;
  }

  function saveBar(): HTMLElement[] {
    if (!drafts.has(key)) return [];
    const bar = el("div", "panel save-bar");
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", t("menu.useThis"));
    const name = monthLabel(language, month);
    const scope = (isOnlyThisMonth: boolean) => () => change((next) => (next.isOnlyThisMonth = isOnlyThisMonth));
    const actions = el("div", "row");
    actions.append(
      button(t("action.undo"), () => {
        draft = fresh();
        drafts.delete(key);
        draw();
      }),
      button(
        t("menu.save"),
        (self) =>
          run(self, async () => {
            await page.send("PUT", "/meals/norms", { month, norms: { ...norms, weekPlans: draft.weekPlans, weekOrder: draft.weekOrder }, isOnlyThisMonth: draft.isOnlyThisMonth });
            drafts.delete(key);
            await page.refresh("state.saved");
          }),
        "btn btn-primary",
      ),
    );
    bar.append(
      el("b", "section-title", t("menu.useThis")),
      choice("scope", "from", t("menu.fromMonth", { month: name }), "", !draft.isOnlyThisMonth, scope(false)),
      choice("scope", "only", t("menu.onlyMonth", { month: name }), "", draft.isOnlyThisMonth, scope(true)),
      el("span", "hint", t("menu.earlierStay")),
      actions,
    );
    return [bar];
  }

  function monthTable(): HTMLElement[] {
    const facts = (["meals.workingDays", "meals.cookedDays", "today.plates", "meals.cost"] as const).map((label) => ({ label: t(label), isNumber: true }));
    const rows = CLASS_GROUP_KEYS.filter((group) => account.groups[group].strength || account.groups[group].plates).map((group) => {
      const { cookedDays, plates, cost } = account.groups[group];
      return { cells: [t(`attendance.${group}`), account.workingDays, cookedDays, plates, cost] };
    });
    return rows.length ? [el("h2", "section-title", t("menu.monthSoFar")), table([{ label: t("attendance.group") }, ...facts], rows)] : [];
  }

  function drawLibrary() {
    const top = el("div", "field-head");
    const title = el("div");
    title.append(el("h2", "section-title", t("menu.library")), el("p", "hint", t("menu.libraryHint")));
    const add = button(t("menu.add"), () => {
      change((next) => addMenusUpTo(next, next.weekPlans.length, norms));
      body.querySelector<HTMLElement>(`[data-key="menu ${draft.weekPlans.length - 1} 1"]`)?.focus();
    }, "btn btn-primary");
    add.dataset.key = "add menu";
    add.disabled = draft.weekPlans.length >= WEEKS_IN_MONTH;
    const back = el("a", "btn btn-secondary", t("menu.goSelect"));
    back.href = "/school/meals";
    const actions = el("div", "row");
    actions.append(add, back);
    top.append(title, actions);
    show(body, top, library(), ...saveBar());
  }

  function drawMonth() {
    const title = el("div", "field-head");
    const manage = el("a", "link", t("menu.manage"));
    manage.href = "/school/menus";
    title.append(el("h2", "section-title", t("menu.select")), manage);
    const split = el("div", "split");
    const side = el("div", "side");
    side.append(patternChoice());
    const main = el("div", "main");
    main.append(title, selectedMenus());
    split.append(side, main);
    const head = el("div", "field-head");
    head.append(el("h2", "section-title", monthLabel(language, month)), el("span", "hint", t("menu.dayHint")));
    show(body, split, head, calendar(), ...dayEditor(), ...monthTable(), ...saveBar());
  }
  function draw() {
    if (view === "library") drawLibrary();
    else drawMonth();
  }

  host.append(mealsHead(page, "meals"));
  const missing = CLASS_GROUP_KEYS.reduce((sum, group) => sum + missingEntries[group], 0);
  if (missing && view === "month") host.append(el("p", "warn-line", t("meals.attendanceHint", { count: missing })));
  host.append(body);
  draw();
};
export const menu = menuPage("month");
export const menus = menuPage("library");

function choice(name: string, value: string, label: string, hint: string, isChecked: boolean, onPick: () => void): HTMLElement {
  const option = el("label", "choice");
  const input = el("input");
  input.type = "radio";
  input.name = name;
  input.checked = isChecked;
  input.dataset.key = `${name} ${value}`;
  input.onchange = onPick;
  const text = el("span", undefined, label);
  if (hint) text.append(el("small", undefined, hint));
  option.append(input, text);
  return option;
}
