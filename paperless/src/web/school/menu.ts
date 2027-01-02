/* Menus. The school makes its weekly menus once (A to F) and then selects which one each week of the month follows. */
import { CLASS_GROUP_KEYS } from "../../school/attendance.ts";
import { datesOfMonth, weekdayOf } from "../../school/calendar.ts";
import { dayLabel, monthLabel, shortWeekdayLabel, weekdayLabel } from "../../school/i18n.ts";
import { DEFAULT_NORMS } from "../../school/meals/defaultNorms.ts";
import { plannedDish, weekOfMonth, WEEKS_IN_MONTH, type MealNorms } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import { button, linkTo } from "../ui/button.ts";
import { box, el, nest, row, show } from "../ui/dom.ts";
import { selectInput } from "../ui/field.ts";
import { choice, headRow, hint, panel, sectionTitle } from "../ui/layout.ts";
import { saveBar } from "../ui/save.ts";
import { table } from "../ui/table.ts";
import { openDayDialog } from "./dayDish.ts";
import { mealsHead, MENU_LETTERS } from "./mealsHead.ts";
import { MenuPlan, PATTERNS, type Pattern } from "./menuPlan.ts";
import type { Section, SchoolPage } from "./page.ts";
import { endTip, tipFor } from "./tip.ts";

const MONDAY_TO_SATURDAY = [1, 2, 3, 4, 5, 6];

/** What both pages share: the plan being changed, how it is named, and saving it. */
class MenuEditor {
  readonly body = box("workspace");
  readonly plan: MenuPlan;

  constructor(
    readonly page: SchoolPage,
    readonly norms: MealNorms,
    private readonly build: (editor: MenuEditor) => HTMLElement[],
  ) {
    this.plan = new MenuPlan(`${page.school.id}.${page.shown.month}`, norms);
    this.draw();
  }
  draw() {
    show(this.body, ...this.build(this), this.plan.isChanged && this.saveBar());
  }
  change(edit: (plan: MenuPlan) => void) {
    edit(this.plan);
    this.plan.keep();
    this.draw();
  }

  name = (menu: number) => this.page.t("menu.menu", { letter: MENU_LETTERS[this.page.language][menu]! });
  options = () => this.plan.menus.map((_, menu) => ({ value: String(menu), label: this.name(menu) }));
  weeks(weeks: number[]): string {
    const { t } = this.page;
    return weeks.length === WEEKS_IN_MONTH ? t("menu.everyWeek") : weeks.length === 1 ? t("menu.week", { week: weeks[0]! }) : t("menu.weeks", { weeks: weeks.join(", ") });
  }

  private saveBar(): HTMLElement {
    const { page, plan, norms } = this;
    const { t, language } = page;
    const month = monthLabel(language, page.shown.month);
    const scope = (isOnly: boolean, label: string) => choice({ group: "scope", value: isOnly ? "only" : "from", label, isChecked: plan.isOnlyThisMonth === isOnly, onPick: () => this.change((next) => (next.isOnlyThisMonth = isOnly)) });
    const undo = button(t("action.undo"), () => {
      plan.reset();
      this.draw();
    });
    const bar = saveBar({
      label: t("menu.save"),
      isFloating: true,
      before: [el("b", "section-title", t("menu.useThis")), scope(false, t("menu.fromMonth", { month })), scope(true, t("menu.onlyMonth", { month })), hint(t("menu.earlierStay")), undo],
      onSave: async () => {
        await page.send("PUT", "/meals/norms", { month: page.shown.month, norms: { ...norms, weekPlans: [...plan.menus], weekOrder: [...plan.order] }, isOnlyThisMonth: plan.isOnlyThisMonth });
        plan.forget();
        endTip(page.school.id, "menu");
        await page.refresh("state.saved");
      },
    });
    bar.element.setAttribute("role", "group");
    bar.element.setAttribute("aria-label", t("menu.useThis"));
    bar.update({ isDirty: true });
    return bar.element;
  }
}

/** Selects the menus the month follows, and changes single days. */
export const menu: Section = async (page, host) => {
  const view = await page.get<MealView>(`/meals?month=${page.shown.month}`);
  const missing = CLASS_GROUP_KEYS.reduce((sum, group) => sum + view.missingEntries[group], 0);
  const { t, language } = page;
  const editor = new MenuEditor(page, view.account.norms, (editor) => [
    box("split", box("side", patternChoice(editor)), box("main", headRow(sectionTitle(t("menu.select")), linkTo(t("menu.manage"), "/school/menus")), selectedMenus(editor))),
    headRow(sectionTitle(monthLabel(language, page.shown.month)), hint(t("menu.dayHint"))),
    calendar(editor, view.account),
    ...monthSoFar(page, view.account),
  ]);
  const warning = missing ? el("p", "warn-line", t("meals.attendanceHint", { count: missing })) : null;
  nest(host, mealsHead(page, "meals"), tipFor(page, "menu"), warning, editor.body);
};

/** Where the menus are made. */
export const menus: Section = async (page, host) => {
  const { account } = await page.get<MealView>(`/meals?month=${page.shown.month}`);
  const { t } = page;
  const editor = new MenuEditor(page, account.norms, (editor) => {
    const add = button(
      t("menu.add"),
      () => {
        editor.change((plan) => plan.add());
        editor.body.querySelector<HTMLElement>(`[data-key="menu ${editor.plan.menus.length - 1} 1"]`)?.focus();
      },
      { variant: "primary", key: "add menu", isDisabled: editor.plan.isFull },
    );
    return [headRow(box("", sectionTitle(t("menu.library")), hint(t("menu.libraryHint"))), row(add, linkTo(t("menu.goSelect"), "/school/meals", { variant: "secondary" }))), menuLibrary(editor)];
  });
  host.append(mealsHead(page, "meals"), editor.body);
};

function patternChoice(editor: MenuEditor): HTMLElement {
  const { t } = editor.page;
  const { plan } = editor;
  const choices = nest(el("fieldset", "choices"), el("legend", undefined, t("menu.repeat")));
  const use = (pattern: Pattern) => editor.change((next) => next.repeat(pattern));
  for (const pattern of PATTERNS) choices.append(choice({ group: "pattern", value: pattern, label: t(`menu.${pattern}`), hint: t(`menu.${pattern}Hint`), isChecked: pattern === plan.pattern, onPick: () => use(pattern) }));
  return panel(undefined, choices, plan.canGoBack && button(t("menu.backToReady"), () => editor.change((next) => next.backToReady()), { variant: "link" }));
}

/** The weekday and its dish, as text or as a choice. */
function menuCard(editor: MenuEditor, head: HTMLElement, rowFor: (weekday: number) => HTMLElement): HTMLElement {
  return panel(undefined, head, ...MONDAY_TO_SATURDAY.map((weekday) => {
    const control = rowFor(weekday);
    return nest(el(control instanceof HTMLSelectElement ? "label" : "div", "menu-row", weekdayLabel(editor.page.language, weekday)), control);
  }));
}

/** Two menus in turn, or one for every week, are selected here. Other weeks are selected in the calendar. */
function selectedMenus(editor: MenuEditor): HTMLElement {
  const { plan } = editor;
  const { t } = editor.page;
  const { pattern } = plan;
  return box(
    "menus",
    ...plan.slots().map((weeks) => {
      const current = plan.order[weeks[0]! - 1]!;
      const canSelect = pattern === "two" || pattern === "same";
      const select = () =>
        selectInput(editor.options(), String(current), (value) => editor.change((next) => next.follow(weeks, Number(value), pattern)), { key: `slot ${weeks[0]}`, describe: `${t("menu.select")}, ${editor.weeks(weeks)}`, isReady: true });
      const title = (text: string) => el("h3", "section-title", text);
      const head = canSelect ? headRow(title(editor.weeks(weeks)), nest(box("menu-select"), select())) : headRow(title(editor.name(current)), hint(editor.weeks(weeks)));
      return menuCard(editor, head, (weekday) => el("span", "menu-dish", plan.menus[current]![weekday - 1]));
    }),
  );
}

/** Every menu the school has made, whether or not a week follows it. */
function menuLibrary(editor: MenuEditor): HTMLElement {
  const { plan, norms } = editor;
  const { t } = editor.page;
  const dishes = norms.dishes.map((dish) => ({ value: dish.name, label: dish.name }));
  return box(
    "menus",
    ...plan.menus.map((week, menu) => {
      const weeks = plan.weeksOf(menu);
      const remove = () => button(t("action.remove"), () => editor.change((next) => next.remove(menu)), { variant: "link", describe: `${t("action.remove")}, ${editor.name(menu)}` });
      const head = headRow(el("h3", "section-title", editor.name(menu)), weeks.length ? hint(editor.weeks(weeks)) : remove());
      return menuCard(editor, head, (weekday) => selectInput(dishes, week[weekday - 1]!, (dish) => editor.change((next) => next.setDish(menu, weekday, dish)), { key: `menu ${menu} ${weekday}`, isReady: true }));
    }),
  );
}

function calendar(editor: MenuEditor, account: MealView["account"]): HTMLElement {
  const { page, plan, norms } = editor;
  const { t, language } = page;
  const preview: MealNorms = { ...norms, weekPlans: [...plan.menus], weekOrder: [...plan.order] };

  const dayCell = (date: string) => {
    const index = Number(date.slice(8)) - 1;
    const day = account.days[index]!;
    const planned = plannedDish(preview, date);
    const dish = day.isChanged ? day.dish : planned;
    const plates = CLASS_GROUP_KEYS.reduce((sum, group) => sum + (account.groups[group].days[index]!.present ?? 0), 0);
    const cell = button("", () => openDayDialog(page, preview, { date, planned, dish, isChanged: day.isChanged }), { variant: "plain", key: date });
    cell.className = ["day", day.isChanged && "is-changed", dish === null && !day.isChanged && "is-off"].filter(Boolean).join(" ");
    cell.setAttribute("aria-haspopup", "dialog");
    cell.setAttribute("aria-label", `${dayLabel(language, date)}, ${dish ?? t("state.holiday")}`);
    const number = nest(el("b", undefined, String(index + 1)), el("span", "weekday", ` ${shortWeekdayLabel(language, weekdayOf(date))}`), day.isChanged && " ", day.isChanged && el("em", undefined, t("menu.changed")));
    return nest(cell, number, el("span", undefined, dish ?? t("state.holiday")), plates > 0 && el("small", "num", t("menu.plates", { count: plates })));
  };

  const names = box("week week-head", el("span"), ...[0, ...MONDAY_TO_SATURDAY].map((weekday) => el("span", undefined, shortWeekdayLabel(language, weekday))));
  const weeks = [...Map.groupBy(datesOfMonth(page.shown.month), weekOfMonth)].map(([week, dates]) => {
    const select = selectInput(editor.options(), String(plan.order[week - 1]), (value) => editor.change((next) => next.follow([week], Number(value), "pick")), { key: `week ${week}`, isReady: true });
    const blanks = Array.from({ length: weekdayOf(dates[0]!) }, () => el("span", "day-blank"));
    return box("week", nest(el("label", "week-pick", t("menu.week", { week })), select), ...blanks, ...dates.map(dayCell));
  });
  return box("calendar", names, ...weeks);
}

function monthSoFar({ t }: SchoolPage, account: MealView["account"]): HTMLElement[] {
  const facts = (["meals.workingDays", "meals.cookedDays", "today.plates", "meals.cost"] as const).map((label) => ({ label: t(label), isNumber: true }));
  const rows = CLASS_GROUP_KEYS.filter((group) => account.groups[group].strength || account.groups[group].plates).map((group) => {
    const { cookedDays, plates, cost } = account.groups[group];
    return { cells: [t(`attendance.${group}`), account.workingDays, cookedDays, plates, cost] };
  });
  return rows.length ? [sectionTitle(t("menu.monthSoFar")), table([{ label: t("attendance.group") }, ...facts], rows)] : [];
}
