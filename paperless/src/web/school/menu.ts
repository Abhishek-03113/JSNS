/* The month's menu: which weekly menu each week follows, and the days that differ. */
import { CLASS_GROUP_KEYS } from "../../school/attendance.ts";
import { datesOfMonth, weekdayOf } from "../../school/calendar.ts";
import { dayLabel, monthLabel, shortWeekdayLabel, weekdayLabel, type Language } from "../../school/i18n.ts";
import { DEFAULT_NORMS } from "../../school/meals/defaultNorms.ts";
import { DEFAULT_WEEK_ORDER, plannedDish, weekOfMonth, WEEKS_IN_MONTH, type MealNorms, type WeekPlan } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import { el } from "../lib/ui.ts";
import { dishSelect } from "./dish.ts";
import { button, chip, mealsHead, panel, run, selectInput, show, shown, table, type SchoolPage, type Section } from "./page.ts";

type Pattern = "two" | "same" | "each" | "pick";
const ORDERS: Record<Exclude<Pattern, "pick">, number[]> = { two: DEFAULT_WEEK_ORDER, same: Array(WEEKS_IN_MONTH).fill(0), each: Array.from({ length: WEEKS_IN_MONTH }, (_, i) => i) };
const LETTERS: Record<Language, string[]> = { en: ["A", "B", "C", "D", "E", "F"], mr: ["अ", "ब", "क", "ड", "इ", "फ"] };
const MONDAY_TO_SATURDAY = [1, 2, 3, 4, 5, 6];

interface Draft {
  weekPlans: WeekPlan[];
  weekOrder: number[];
  /** "I choose for each week" stays selected even while the choice matches another pattern. */
  isPicking: boolean;
  isOnlyThisMonth: boolean;
}
/** Menus changed but not saved, by school and month. */
const drafts = new Map<string, Draft>();
let selectedDate: string | null = null;

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function patternOf({ weekOrder, isPicking }: Draft): Pattern {
  if (isPicking) return "pick";
  return (Object.keys(ORDERS) as (keyof typeof ORDERS)[]).find((name) => isSame(ORDERS[name], weekOrder)) ?? "pick";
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

/** Only the menus some week follows, lettered again from the first. */
function withoutUnused({ weekPlans, weekOrder }: Draft): Pick<MealNorms, "weekPlans" | "weekOrder"> {
  const used = [...new Set(weekOrder)].sort();
  return { weekPlans: used.map((index) => weekPlans[index]!), weekOrder: weekOrder.map((index) => used.indexOf(index)) };
}

export const menu: Section = async (page, host) => {
  const { t, language } = page;
  const { month } = shown;
  const { account, missingEntries } = await page.get<MealView>(`/meals?month=${month}`);
  const { norms } = account;
  const key = `${page.school.id} ${month}`;
  const fresh = (): Draft => ({ weekPlans: structuredClone(norms.weekPlans), weekOrder: [...norms.weekOrder], isPicking: false, isOnlyThisMonth: false });
  let draft = drafts.get(key) ?? fresh();
  const letter = (index: number) => LETTERS[language][index]!;

  const body = el("div", "workspace");
  const change = (edit: (next: Draft) => void) => {
    edit(draft);
    if (isSame(withoutUnused(draft), { weekPlans: norms.weekPlans, weekOrder: norms.weekOrder })) drafts.delete(key);
    else drafts.set(key, draft);
    draw();
  };
  const useOrder = (pattern: Pattern) =>
    change((next) => {
      next.isPicking = pattern === "pick";
      if (pattern === "pick") return;
      addMenusUpTo(next, Math.max(...ORDERS[pattern]), norms);
      next.weekOrder = [...ORDERS[pattern]];
    });

  const canReset = DEFAULT_NORMS.weekPlans.flat().every((name) => norms.dishes.some((dish) => dish.name === name));
  const isReadyMade = () => isSame(withoutUnused(draft), { weekPlans: DEFAULT_NORMS.weekPlans, weekOrder: DEFAULT_NORMS.weekOrder });

  function patternChoice(): HTMLElement {
    const box = panel();
    const choices = el("fieldset", "choices");
    choices.append(el("legend", undefined, t("menu.repeat")));
    const current = patternOf(draft);
    for (const pattern of ["two", "same", "each", "pick"] as const) choices.append(choice("pattern", pattern, t(`menu.${pattern}`), t(`menu.${pattern}Hint`), pattern === current, () => useOrder(pattern)));
    box.append(choices);
    if (!isReadyMade() && canReset) {
      box.append(
        button(
          t("menu.backToReady"),
          () =>
            change((next) => {
              next.weekPlans = structuredClone(DEFAULT_NORMS.weekPlans);
              next.weekOrder = [...DEFAULT_NORMS.weekOrder];
              next.isPicking = false;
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
      const options = LETTERS[language].map((_, index) => ({ value: String(index), label: t(draft.weekPlans[index] ? "menu.menu" : "menu.newMenu", { letter: letter(index) }) }));
      const select = selectInput(options, String(draft.weekOrder[week - 1]), (value) =>
        change((next) => {
          addMenusUpTo(next, Number(value), norms);
          next.weekOrder[week - 1] = Number(value);
          next.isPicking = true;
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

  function menuCards(): HTMLElement {
    const cards = el("div", "menus");
    const names = norms.dishes.map((dish) => ({ value: dish.name, label: dish.name }));
    for (const index of [...new Set(draft.weekOrder)].sort()) {
      const card = panel();
      const weeks = draft.weekOrder.flatMap((plan, i) => (plan === index ? [i + 1] : []));
      const head = el("div", "field-head");
      head.append(
        el("h3", "section-title", t("menu.menu", { letter: letter(index) })),
        el("span", "hint", weeks.length === WEEKS_IN_MONTH ? t("menu.everyWeek") : weeks.length === 1 ? t("menu.week", { week: weeks[0]! }) : t("menu.weeks", { weeks: weeks.join(", ") })),
      );
      card.append(head);
      for (const weekday of MONDAY_TO_SATURDAY) {
        const row = el("label", "menu-row", weekdayLabel(language, weekday));
        const select = selectInput(names, draft.weekPlans[index]![weekday - 1]!, (value) => change((next) => (next.weekPlans[index]![weekday - 1] = value)));
        select.classList.add("ready");
        select.dataset.key = `menu ${index} ${weekday}`;
        row.append(select);
        card.append(row);
      }
      cards.append(card);
    }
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
            await page.send("PUT", "/meals/norms", { month, norms: { ...norms, ...withoutUnused(draft) }, isOnlyThisMonth: draft.isOnlyThisMonth });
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
    const facts = (["meals.workingDays", "meals.cookedDays", "meals.plates", "meals.cost"] as const).map((label) => ({ label: t(label), isNumber: true }));
    const rows = CLASS_GROUP_KEYS.filter((group) => account.groups[group].strength || account.groups[group].plates).map((group) => {
      const { cookedDays, plates, cost } = account.groups[group];
      return { cells: [t(`attendance.${group}`), account.workingDays, cookedDays, plates, cost] };
    });
    return rows.length ? [el("h2", "section-title", t("menu.monthSoFar")), table([{ label: t("attendance.group") }, ...facts], rows)] : [];
  }

  function draw() {
    const split = el("div", "split");
    const side = el("div", "side");
    side.append(patternChoice());
    const main = el("div", "main");
    main.dataset.tour = "menu";
    const head = el("div", "field-head");
    head.append(el("h2", "section-title", monthLabel(language, month)), el("span", "hint", t("menu.dayHint")));
    main.append(head, calendar(), ...dayEditor());
    split.append(side, main);
    const title = el("div", "row");
    title.append(el("h2", "section-title", t("menu.dishes")), isReadyMade() ? chip(t("key.readyTag")) : chip(t("key.changedTag"), "done"));
    show(body, split, title, menuCards(), ...monthTable(), ...saveBar());
  }

  host.append(mealsHead(page, "meals"));
  const missing = CLASS_GROUP_KEYS.reduce((sum, group) => sum + missingEntries[group], 0);
  if (missing) host.append(el("p", "warn-line", t("meals.attendanceHint", { count: missing })));
  host.append(body);
  draw();
};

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
