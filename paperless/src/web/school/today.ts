/* One day: how many came, and the meal worked out from it. */
import { attendancePercent, CLASS_GROUP_KEYS, classGroupOf, SCOPES, type AttendanceRecord, type ByClassGroup, type DaySummary, type Scope } from "../../school/attendance.ts";
import { addDays, monthOf, today as todayDate, weekdayOf } from "../../school/calendar.ts";
import { dayLabel, weekdayLabel } from "../../school/i18n.ts";
import { roundNoise } from "../../school/meals/accounts.ts";
import { FOOD_ITEMS, SEASONINGS, weekOfMonth, type FoodItem } from "../../school/meals/norms.ts";
import type { AttendanceView, MealView } from "../../school/service.ts";
import type { ClassRecord } from "../../school/store.ts";
import { el } from "../lib/ui.ts";
import { dishSelect } from "./dish.ts";
import { button, chip, classLabel, dateInput, disclosure, errorField, errorText, panel, run, table, valueKey, type SchoolPage, type Section } from "./page.ts";

/** How far back unfinished days are looked for. */
const DAYS_BACK = 30;

interface Draft {
  present: string;
  enrolled: number;
}
/** Numbers typed but not saved, by school, day and class. */
const drafts = new Map<string, Map<string, Draft>>();
function draftsOf(page: SchoolPage): Map<string, Draft> {
  const key = `${page.school.id} ${page.shown.date}`;
  const found = drafts.get(key) ?? new Map<string, Draft>();
  drafts.set(key, found);
  return found;
}

export const today: Section = async (page, host) => {
  const { t, language } = page;
  const { date } = page.shown;
  const goTo = (next: string) => {
    if (next > todayDate()) return;
    page.shown.date = next;
    page.redraw();
  };
  const back = addDays(todayDate(), -DAYS_BACK);
  const [from, to] = date < back ? [date, date] : [back, todayDate()];
  const view = await page.get<AttendanceView>(`/attendance?from=${from}&to=${to}`);
  const day = view.days.find((candidate) => candidate.date === date)!;

  const arrow = (label: string, sign: string, days: number) => {
    const control = button(sign, () => goTo(addDays(date, days)));
    control.setAttribute("aria-label", label);
    control.dataset.key = `day ${days}`;
    return control;
  };
  const next = arrow(t("today.next"), "›", 1);
  next.disabled = date >= todayDate();
  const picker = dateInput(date, goTo);
  picker.max = todayDate();
  picker.classList.add("ready");
  picker.setAttribute("aria-label", t("attendance.date"));
  const title = el("div", "row");
  title.append(el("h1", "page-title", `${weekdayLabel(language, weekdayOf(date))}, ${dayLabel(language, date)}`), arrow(t("today.previous"), "‹", -1), next, picker);
  const head = el("div", "page-head");
  head.append(title, valueKey(t));

  const meal = mealPanel(page, day);
  const main = el("div", "main");
  const side = el("div", "side");
  const needed = el("div");
  side.append(meal.box, needed);
  if (day.isHoliday) main.append(holidayNotice(page));
  else main.append(...entryTable(page, view, meal.showPlates));
  const split = el("div", "split");
  split.append(main, side);
  host.append(head, split);
  void meal.loaded.then((account) => needed.append(...neededList(page, view, account, goTo)));
};

function holidayNotice(page: SchoolPage): HTMLElement {
  const { t } = page;
  const { date } = page.shown;
  const notice = panel(t("state.holiday"));
  if (weekdayOf(date) === 0) notice.append(el("p", "hint", t("today.sundayHint")));
  else notice.append(el("p", "hint", t("attendance.holidayHint")), button(t("attendance.makeWorking"), (self) => run(self, () => page.save("DELETE", `/days/${date}`))));
  return notice;
}

/** One number per class. Empty means the class isn't marked. */
class EntryRow {
  readonly present = el("input", "input count");
  readonly absent = el("span");
  readonly strength = el("span");
  readonly action = el("div", "status-cell");
  enrolled: number;
  private error: string | null = null;

  constructor(
    private readonly page: SchoolPage,
    readonly schoolClass: ClassRecord,
    private readonly saved: AttendanceRecord | undefined,
    private readonly typed: Map<string, Draft>,
    private readonly onChange: () => void,
  ) {
    const draft = typed.get(schoolClass.id);
    this.enrolled = draft?.enrolled ?? saved?.enrolled ?? schoolClass.enrolled;
    Object.assign(this.present, { type: "number", inputMode: "numeric", min: "0", value: draft?.present ?? saved?.present ?? "" });
    this.present.dataset.key = schoolClass.id;
    this.present.setAttribute("aria-label", `${classLabel(schoolClass)}, ${page.t("attendance.present")}`);
    this.present.oninput = () => this.keep();
  }

  set(present: number, enrolled = this.enrolled) {
    this.present.value = String(present);
    this.enrolled = enrolled;
    this.keep();
  }
  private keep() {
    this.error = null;
    if (this.isChanged) this.typed.set(this.schoolClass.id, { present: this.present.value, enrolled: this.enrolled });
    else this.typed.delete(this.schoolClass.id);
    this.onChange();
  }

  get isEmpty() {
    return this.present.value === "" && !this.present.validity.badInput;
  }
  get problem(): string | null {
    if (this.isEmpty) return null;
    const count = this.present.value === "" ? NaN : Number(this.present.value);
    if (!Number.isInteger(count) || count < 0) return this.page.t("error.whole_number");
    return count > this.enrolled ? this.page.t("today.onlyEnrolled", { count: this.enrolled }) : null;
  }
  get counts(): { present: number; absent: number } | null {
    if (this.isEmpty || this.problem) return null;
    const present = Number(this.present.value);
    return { present, absent: this.enrolled - present };
  }
  get isChanged() {
    return this.isEmpty ? this.saved !== undefined : this.present.value !== String(this.saved?.present ?? "") || this.enrolled !== this.saved?.enrolled;
  }
  get isSaved() {
    return this.saved !== undefined;
  }

  showError(text: string) {
    this.error = text;
    this.draw();
  }
  draw() {
    const { t } = this.page;
    const problem = this.error ?? this.problem;
    this.strength.textContent = String(this.enrolled);
    this.absent.textContent = String(this.counts?.absent ?? "–");
    this.present.setAttribute("aria-invalid", String(problem !== null));
    this.action.replaceChildren();
    if (problem) {
      const note = el("span", "note", problem);
      note.setAttribute("role", "alert");
      this.action.append(note);
    } else if (this.isEmpty) this.action.append(button(t("today.allPresent"), () => this.set(this.enrolled), "link"));
    const current = this.schoolClass.enrolled;
    if (this.saved && this.enrolled !== current) {
      this.action.append(
        el("span", "muted", t("attendance.recordedStrength", { recorded: this.saved.enrolled, current })),
        button(t("attendance.useCurrent"), () => this.set(Math.min(current, Number(this.present.value)), current), "link"),
      );
    }
  }
}

function entryTable(page: SchoolPage, { records }: AttendanceView, showPlates: (plates: ByClassGroup<number> | null) => void): HTMLElement[] {
  const { t } = page;
  const { date } = page.shown;
  const typed = draftsOf(page);
  const byClass = new Map(records.filter((record) => record.date === date).map((record) => [record.classId, record]));
  const open = page.classes.filter((schoolClass) => byClass.has(schoolClass.id) || !schoolClass.closedOn || schoolClass.closedOn > date);
  if (!open.length) {
    const hint = panel();
    const link = el("a", "link", t("nav.classes"));
    link.href = "/school/classes";
    hint.append(el("p", "hint", t("setup.classesHint")), link);
    return [hint];
  }
  const rows: EntryRow[] = open.map((schoolClass) => new EntryRow(page, schoolClass, byClass.get(schoolClass.id), typed, () => update()));
  const inScope = (scope: Scope) => rows.filter((row) => scope === "school" || classGroupOf(row.schoolClass.grade) === scope);
  const scopes = SCOPES.filter((scope) => scope === "school" || (inScope(scope).length && inScope(scope).length < rows.length));
  const totals = new Map(scopes.map((scope) => [scope, { strength: el("span"), present: el("span"), absent: el("span"), note: el("span") }]));

  const save = button(
    t("action.save"),
    (self) =>
      run(self, async () => {
        self.textContent = t("action.saving");
        const entries = rows.filter((row) => row.isChanged).map((row) => ({ classId: row.schoolClass.id, ...(row.counts ?? { present: null, absent: null }) }));
        try {
          await page.send("PUT", "/attendance", { date, entries });
          typed.clear();
          await page.refresh("state.saved");
        } catch (error) {
          rows.find((row) => row.schoolClass.id === errorField(error))?.showError(errorText(error, t));
          throw error;
        }
      }).finally(() => {
        self.textContent = t("action.save");
        update();
      }),
    "btn btn-primary",
  );
  save.dataset.key = "save";
  const rest = button(t("today.restPresent"), () => {
    for (const row of rows) if (row.isEmpty) row.set(row.enrolled);
  });
  const holiday = button(t("attendance.makeHoliday"), (self) => run(self, () => page.save("PUT", `/days/${date}`, { dish: null })), "link");
  const status = el("span", "hint");
  status.setAttribute("role", "status");

  function update() {
    for (const row of rows) row.draw();
    const filled = rows.filter((row) => !row.isEmpty).length;
    const hasProblem = rows.some((row) => row.problem);
    const isChanged = rows.some((row) => row.isChanged);
    save.disabled = hasProblem || !isChanged;
    rest.disabled = filled === rows.length;
    status.textContent = hasProblem
      ? t("today.fixFirst")
      : isChanged
        ? t("today.progress", { count: filled, total: rows.length })
        : !filled
          ? ""
          : filled === rows.length
            ? t("today.saved")
            : t("today.savedPart", { count: rows.length - filled });
    for (const [scope, cells] of totals) {
      const all = inScope(scope);
      const marked = all.flatMap((row) => (row.counts ? [{ ...row.counts, enrolled: row.enrolled }] : []));
      const sum = (value: (entry: { present: number; absent: number; enrolled: number }) => number) => marked.reduce((total, entry) => total + value(entry), 0);
      const figures = { enrolled: sum((entry) => entry.enrolled), present: sum((entry) => entry.present) };
      cells.strength.textContent = String(all.reduce((total, row) => total + row.enrolled, 0));
      cells.present.textContent = marked.length ? String(figures.present) : "–";
      cells.absent.textContent = marked.length ? String(sum((entry) => entry.absent)) : "–";
      cells.note.textContent = !marked.length ? "" : marked.length < all.length ? `${marked.length} / ${all.length}` : `${attendancePercent(figures)?.toFixed(2) ?? "–"}%`;
    }
    const platesOf = (group: Scope) => inScope(group).reduce((total, row) => total + (row.counts?.present ?? 0), 0);
    showPlates(rows.some((row) => row.counts) ? { "1-5": platesOf("1-5"), "6-8": platesOf("6-8") } : null);
  }

  const columns = [{ label: t("class.class") }, { label: t("class.enrolled"), isNumber: true }, { label: t("attendance.present"), isFill: true }, { label: t("attendance.absent"), isNumber: true }, { label: "" }];
  const entries = table(columns, [
    ...rows.map((row) => ({ cells: [classLabel(row.schoolClass), row.strength, row.present, row.absent, row.action] })),
    ...[...totals].map(([scope, cells]) => ({ cells: [t(`attendance.${scope}`), cells.strength, cells.present, cells.absent, cells.note], isTotal: true })),
  ]);
  const foot = el("div", "row");
  foot.append(save, rest, holiday, status);
  update();
  return [entries, foot];
}

/** Its labels show at once; the figures wait for the menu. */
function mealPanel(page: SchoolPage, day: DaySummary) {
  const { t } = page;
  const { date } = page.shown;
  const box = panel(t("today.meal"));
  const body = el("div", "rows");
  body.style.gap = "12px";
  body.append(factRow(t("today.plates"), el("span", "skeleton word")), factRow(t("meals.cost"), el("span", "skeleton word")));
  box.append(el("p", "hint", t("today.mealHint")), body);

  let plates: ByClassGroup<number> | null = null;
  let draw = () => {};
  const loaded = page.get<MealView>(`/meals?month=${monthOf(date)}`).then(({ account }) => {
    const meal = account.days.find((candidate) => candidate.date === date)!;
    const { norms } = account;
    const field = el("label", "field");
    const label = el("span", "field-head");
    label.append(el("span", "stat-label", t("meals.cooked")), meal.isChanged ? chip(t("today.changedDay"), "done") : chip(t("today.fromMenu", { week: weekOfMonth(date) })));
    field.append(label, dishSelect(page, norms, { date, planned: meal.plannedDish, dish: meal.dish, isChanged: meal.isChanged }));
    const facts = el("div", "rows");
    facts.style.gap = "12px";
    body.replaceChildren(field, facts);

    const grams = norms.dishes.find((dish) => dish.name === meal.dish)?.gramsPerChild;
    const items = grams ? FOOD_ITEMS.filter((item) => !(SEASONINGS as readonly FoodItem[]).includes(item) && CLASS_GROUP_KEYS.some((group) => grams[group][item])) : [];
    draw = () => {
      if (!grams || day.isHoliday) return facts.replaceChildren();
      const total = (of: (group: (typeof CLASS_GROUP_KEYS)[number]) => number) => roundNoise(CLASS_GROUP_KEYS.reduce((sum, group) => sum + of(group) * (plates?.[group] ?? 0), 0));
      const figure = (text: string) => (plates ? text : "–");
      const isOpen = facts.querySelector("details")?.open ?? false;
      const how = disclosure(
        t("today.how"),
        ...CLASS_GROUP_KEYS.filter((group) => plates?.[group]).flatMap((group) =>
          items.slice(0, 1).map((item) => el("p", "hint", t("today.howText", { item: t(`food.${item}`), group: t(`attendance.${group}`), plates: plates![group], grams: grams[group][item] ?? 0 }))),
        ),
      );
      how.open = isOpen;
      facts.replaceChildren(
        factRow(t("today.plates"), figure(String(total(() => 1)))),
        ...items.map((item) => factRow(t("today.itemUsed", { item: t(`food.${item}`) }), figure(`${total((group) => (grams[group][item] ?? 0) / 1000).toLocaleString("en-IN", { maximumFractionDigits: 3 })} ${t("meals.kgShort")}`))),
        factRow(t("meals.cost"), figure(total((group) => norms.costPerPlate[group]).toLocaleString("en-IN", { maximumFractionDigits: 2 }))),
        ...(plates ? [how] : []),
      );
    };
    draw();
    return account;
  });
  loaded.catch((error) => body.replaceChildren(el("p", "status error", errorText(error, t)), button(t("action.retry"), () => page.redraw())));
  return {
    box,
    loaded: loaded.catch(() => null),
    showPlates(next: ByClassGroup<number> | null) {
      plates = next;
      draw();
    },
  };
}

function factRow(label: string, value: string | HTMLElement): HTMLElement {
  const row = el("div", "fact");
  const figure = el("span");
  figure.append(value);
  row.append(el("span", undefined, label), figure);
  return row;
}

/** What only the school can add. Empty once everything is there. */
function neededList(page: SchoolPage, view: AttendanceView, account: MealView["account"] | null, goTo: (date: string) => void): HTMLElement[] {
  const { t } = page;
  const { date } = page.shown;
  const items: { label: string; control: HTMLElement }[] = [];
  const link = (href: string) => {
    const element = el("a", "link", t("today.open"));
    element.href = href;
    return element;
  };
  const unfinished = view.days.filter((day) => day.isDue && day.date < todayDate() && day.date !== date && day.totals.school.markedClasses < day.totals.school.expectedClasses);
  if (unfinished.length) items.push({ label: t("today.neededDays", { count: unfinished.length }), control: button(t("today.open"), () => goTo(unfinished[0]!.date), "link") });
  const hasStock = account && CLASS_GROUP_KEYS.some((group) => account.groups[group].entries.length || Object.values(account.groups[group].opening).some((quantity) => quantity !== 0));
  if (account && !hasStock) items.push({ label: t("today.neededStock"), control: link("/school/stock") });
  if (!page.school.profile.udise) items.push({ label: t("today.neededUdise"), control: link("/school/profile") });
  if (!items.length) return [];
  const box = panel(t("today.needed"));
  const list = el("div", "rows");
  for (const { label, control } of items) {
    const row = el("div", "item-row");
    row.append(el("span", "grow", label), control);
    list.append(row);
  }
  box.append(list);
  return [box];
}
