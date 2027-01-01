import { CLASS_GROUP_KEYS, type ClassGroupKey } from "../../school/attendance.ts";
import { firstDateOf, formatDate, lastDateOf, monthOf, today, weekdayOf } from "../../school/calendar.ts";
import { weekdayLabel, type MessageKey } from "../../school/i18n.ts";
import { STOCK_ENTRY_KINDS, type ItemTotals } from "../../school/meals/accounts.ts";
import { FOOD_ITEMS, type Dish, type FoodItem, type MealNorms } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import type { StockRecord } from "../../school/store.ts";
import { el } from "../lib/ui.ts";
import { createForm, type Field } from "./form.ts";
import { button, dateInput, pageHead, panel, run, selectInput, table, type SchoolPage, type Section } from "./page.ts";

interface MealTab {
  label: MessageKey;
  draw(page: SchoolPage, view: MealView, host: HTMLElement): void;
}
const TABS: Record<string, MealTab> = {
  menu: { label: "meals.menu", draw: drawMenu },
  stock: { label: "meals.stock", draw: drawStock },
  norms: { label: "meals.norms", draw: drawNorms },
};
/** Kept across saves. */
const selected = { month: monthOf(today()), tab: "menu" };

const HOLIDAY = "holiday:";
const PLANNED = "planned:";

export const meals: Section = async (page, host) => {
  const { t } = page;
  const view = await page.get<MealView>(`/meals?month=${selected.month}`);
  const month = dateInput(selected.month, (value) => {
    selected.month = value;
    page.redraw();
  }, "month");
  month.setAttribute("aria-label", t("attendance.month"));
  const body = el("div", "workspace");
  const tabs = el("div", "tabs");
  tabs.setAttribute("role", "tablist");
  const show = (key: string) => {
    selected.tab = key;
    for (const tab of tabs.children) tab.setAttribute("aria-selected", String((tab as HTMLElement).dataset.tab === key));
    body.replaceChildren();
    TABS[key]!.draw(page, view, body);
  };
  for (const [key, tab] of Object.entries(TABS)) {
    const item = button(t(tab.label), () => show(key), "tab");
    item.setAttribute("role", "tab");
    item.dataset.tab = key;
    tabs.append(item);
  }
  host.append(pageHead(t("nav.meals"), month), tabs, body);
  show(selected.tab);
};

function drawMenu(page: SchoolPage, { account, missingEntries }: MealView, host: HTMLElement) {
  const { t, language } = page;
  const missing = CLASS_GROUP_KEYS.reduce((sum, group) => sum + missingEntries[group], 0);
  if (missing) host.append(el("p", "warn-line", t("meals.attendanceHint", { count: missing })));
  const facts = (["meals.workingDays", "meals.cookedDays", "meals.plates", "meals.cost"] as const).map((key) => ({ label: t(key), isNumber: true }));
  host.append(
    table(
      [{ label: t("attendance.group") }, ...facts],
      CLASS_GROUP_KEYS.map((group) => {
        const { cookedDays, plates, cost } = account.groups[group];
        return { cells: [t(`attendance.${group}`), account.workingDays, cookedDays, plates, cost] };
      }),
    ),
  );
  const rows = account.days.map((day, i) => {
    const isPlanned = day.dish === day.plannedDish;
    const options = [
      { value: PLANNED, label: `${t("meals.followPlan")}: ${day.plannedDish ?? t("state.holiday")}` },
      ...(day.plannedDish === null ? [] : [{ value: HOLIDAY, label: t("state.holiday") }]),
      ...account.norms.dishes.filter((dish) => dish.name !== day.plannedDish).map((dish) => ({ value: dish.name, label: dish.name })),
    ];
    const select = selectInput(options, isPlanned ? PLANNED : (day.dish ?? HOLIDAY));
    select.setAttribute("aria-label", `${formatDate(day.date)} ${t("meals.cooked")}`);
    select.onchange = async () => {
      const path = `/days/${day.date}`;
      const before = isPlanned ? PLANNED : (day.dish ?? HOLIDAY);
      const trigger = button("", () => {});
      await run(trigger, async () => {
        try {
          if (select.value === PLANNED) await page.save("DELETE", path);
          else await page.save("PUT", path, { dish: select.value === HOLIDAY ? null : select.value });
        } catch (error) {
          select.value = before;
          throw error;
        }
      });
    };
    return { cells: [formatDate(day.date), weekdayLabel(language, weekdayOf(day.date)), select, ...CLASS_GROUP_KEYS.map((group) => (day.dish === null ? "" : account.groups[group].days[i]!.present))] };
  });
  const present = CLASS_GROUP_KEYS.map((group) => ({ label: `${t(`attendance.${group}`)} ${t("attendance.present")}`, isNumber: true }));
  host.append(table([{ label: t("attendance.date") }, { label: t("attendance.day") }, { label: t("meals.cooked") }, ...present], rows));
}

const kilograms = (quantity: number) => (quantity === 0 ? "0" : quantity.toFixed(3));

function drawStock(page: SchoolPage, { account }: MealView, host: HTMLElement) {
  const { t } = page;
  const itemFields = FOOD_ITEMS.map((item): Field => ({ name: item, label: t(`food.${item}`), kind: "number", step: "any" }));
  const fields: Field[] = [
    { name: "kind", label: t("meals.entryKind"), kind: "select", options: STOCK_ENTRY_KINDS.map((kind) => ({ value: kind, label: t(`meals.${kind}`) })) },
    { name: "classGroup", label: t("attendance.group"), kind: "select", options: CLASS_GROUP_KEYS.map((group) => ({ value: group, label: t(`attendance.${group}`) })) },
    { name: "date", label: t("attendance.date"), kind: "date", isRequired: true },
    ...itemFields,
  ];
  const lastDate = lastDateOf(account.month);
  const defaultDate = today() < firstDateOf(account.month) ? firstDateOf(account.month) : today() > lastDate ? lastDate : today();
  const slot = el("div");
  const showForm = (existing?: StockRecord) =>
    slot.replaceChildren(
      createForm({
        fields,
        values: existing ? { ...existing.quantities, kind: existing.kind, classGroup: existing.classGroup, date: existing.date } : { kind: "received", date: defaultDate },
        t,
        submitLabel: t(existing ? "action.save" : "action.add"),
        onCancel: existing && (() => showForm()),
        onSubmit: ({ kind, classGroup, date, ...quantities }) => page.save(existing ? "PUT" : "POST", existing ? `/meals/stock/${existing.id}` : "/meals/stock", { kind, classGroup, date, quantities }),
      }),
    );
  showForm();
  const adding = panel(`${t("meals.addEntry")} (${t("meals.kg")})`);
  adding.append(el("p", "hint", t("meals.carriedHint")), slot);

  for (const group of CLASS_GROUP_KEYS) {
    const figures = account.groups[group];
    const short = FOOD_ITEMS.filter((item) => figures.closing[item] < 0).map((item) => t(`food.${item}`));
    host.append(el("h2", "section-title", t(`attendance.${group}`)));
    if (short.length) host.append(el("p", "warn-line", t("meals.shortage", { items: short.join(", ") })));
    const columns = ["opening", "received", "purchased", "spoiled", "used", "closing"] as const;
    host.append(
      table(
        [{ label: t("meals.item") }, ...columns.map((column) => ({ label: t(`meals.${column}`), isNumber: true }))],
        FOOD_ITEMS.map((item) => ({ cells: [t(`food.${item}`), ...columns.map((column) => kilograms((figures[column] as ItemTotals)[item]))] })),
      ),
    );
  }

  const entries = CLASS_GROUP_KEYS.flatMap((group) => account.groups[group].entries as StockRecord[]).sort((a, b) => a.date.localeCompare(b.date));
  host.prepend(adding);
  if (!entries.length) return;
  const list = entries.map((entry) => {
    const actions = el("div", "row end");
    actions.append(
      button(t("action.edit"), () => (showForm(entry), adding.scrollIntoView({ block: "start" })), "text-btn"),
      button(t("action.remove"), (self) => run(self, () => page.save("DELETE", `/meals/stock/${entry.id}`, undefined, "state.removed")), "text-btn danger"),
    );
    const quantities = FOOD_ITEMS.filter((item) => entry.quantities[item]).map((item) => `${t(`food.${item}`)} ${entry.quantities[item]}`);
    return { cells: [formatDate(entry.date), t(`meals.${entry.kind}`), t(`attendance.${entry.classGroup}`), quantities.join(", "), actions] };
  });
  adding.after(el("h2", "section-title", t("meals.entries")), table([{ label: t("attendance.date") }, { label: t("meals.entryKind") }, { label: t("attendance.group") }, { label: t("meals.kg") }, { label: "" }], list));
}

const WEEK_LABELS = ["meals.weeksOdd", "meals.weeksEven"] as const;
const MONDAY_TO_SATURDAY = [1, 2, 3, 4, 5, 6];

function drawNorms(page: SchoolPage, { account }: MealView, host: HTMLElement) {
  const { t, language } = page;
  const norms: MealNorms = structuredClone(account.norms);
  const save = (next: MealNorms) => page.save("PUT", "/meals/norms", { month: account.month, norms: next });

  const rates = panel(t("meals.norms"));
  const rateField = (name: string, label: string): Field => ({ name, label, kind: "number", step: "any", isRequired: true });
  rates.append(
    el("p", "hint", t("meals.normsHint")),
    createForm({
      fields: [
        { name: "effectiveFrom", label: t("meals.effectiveFrom"), kind: "date", isRequired: true },
        ...CLASS_GROUP_KEYS.map((group) => rateField(group, `${t("meals.costPerPlate")}, ${t(`attendance.${group}`)}`)),
        rateField("cookHonorarium", t("meals.cookHonorarium")),
      ],
      values: { effectiveFrom: norms.effectiveFrom, cookHonorarium: norms.cookHonorarium, ...norms.costPerPlate },
      t,
      submitLabel: t("action.save"),
      onSubmit: (entered) =>
        save({ ...norms, effectiveFrom: String(entered.effectiveFrom), cookHonorarium: Number(entered.cookHonorarium), costPerPlate: { "1-5": Number(entered["1-5"]), "6-8": Number(entered["6-8"]) } }),
    }),
  );

  const plan = panel(t("meals.planned"));
  const names = norms.dishes.map((dish) => ({ value: dish.name, label: dish.name }));
  plan.append(
    table(
      [{ label: t("attendance.day") }, ...WEEK_LABELS.map((key) => ({ label: t(key) }))],
      MONDAY_TO_SATURDAY.map((weekday) => ({
        cells: [weekdayLabel(language, weekday), ...norms.weekPlans.map((days, i) => {
          const select = selectInput(names, days[weekday - 1]!, (value) => (days[weekday - 1] = value));
          select.setAttribute("aria-label", `${weekdayLabel(language, weekday)} ${t(WEEK_LABELS[i]!)}`);
          return select;
        })],
      })),
    ),
    button(t("action.save"), (self) => run(self, () => save(norms)), "btn btn-primary"),
  );

  const dishes = panel(t("meals.dish"));
  const slot = el("div");
  const showDish = (index: number | null) => slot.replaceChildren(dishForm(page, index === null ? null : account.norms.dishes[index]!, (dish) => save(withDish(account.norms, index, dish)), () => slot.replaceChildren()));
  const planned = new Set(account.norms.weekPlans.flat());
  dishes.append(
    table(
      [{ label: t("meals.dish") }, ...CLASS_GROUP_KEYS.map((group) => ({ label: `${t("meals.grams")}, ${t(`attendance.${group}`)}` })), { label: "" }],
      account.norms.dishes.map((dish, i) => {
        const actions = el("div", "row end");
        actions.append(button(t("action.edit"), () => (showDish(i), slot.scrollIntoView({ block: "nearest" })), "text-btn"));
        if (!planned.has(dish.name)) actions.append(button(t("action.remove"), (self) => run(self, () => save({ ...account.norms, dishes: account.norms.dishes.filter((other) => other !== dish) })), "text-btn danger"));
        return { cells: [dish.name, ...CLASS_GROUP_KEYS.map((group) => gramsText(page, dish, group)), actions] };
      }),
    ),
    button(t("meals.addDish"), () => showDish(null)),
    slot,
  );
  host.append(rates, plan, dishes);
}

const gramsText = ({ t }: SchoolPage, dish: Dish, group: ClassGroupKey) =>
  FOOD_ITEMS.filter((item) => dish.gramsPerChild[group][item])
    .map((item) => `${t(`food.${item}`)} ${dish.gramsPerChild[group][item]}`)
    .join(", ");

/** Puts a new or edited dish in the norms; a new name follows through to the weekly plan. */
function withDish(norms: MealNorms, index: number | null, dish: Dish): MealNorms {
  if (index === null) return { ...norms, dishes: [...norms.dishes, dish] };
  const oldName = norms.dishes[index]!.name;
  const [odd, even] = norms.weekPlans.map((plan) => plan.map((name) => (name === oldName ? dish.name : name)));
  return { ...norms, dishes: norms.dishes.with(index, dish), weekPlans: [odd!, even!] };
}

function dishForm(page: SchoolPage, dish: Dish | null, onSave: (dish: Dish) => Promise<void>, onCancel: () => void): HTMLFormElement {
  const { t } = page;
  const keyOf = (group: ClassGroupKey, item: FoodItem) => `${group} ${item}`;
  const grams = CLASS_GROUP_KEYS.flatMap((group) => FOOD_ITEMS.map((item) => ({ group, item })));
  return createForm({
    fields: [
      { name: "name", label: t("meals.dish"), kind: "text", isRequired: true },
      { name: "kheer", label: t("meals.kheer"), kind: "text" },
      { name: "sprouts", label: t("meals.sprouts"), kind: "text" },
      ...grams.map(({ group, item }): Field => ({ name: keyOf(group, item), label: `${t(`food.${item}`)} (g), ${t(`attendance.${group}`)}`, kind: "number", step: "any" })),
    ],
    values: dish ? { name: dish.name, kheer: dish.kheer, sprouts: dish.sprouts, ...Object.fromEntries(grams.map(({ group, item }) => [keyOf(group, item), dish.gramsPerChild[group][item] ?? null])) } : {},
    t,
    submitLabel: t("action.save"),
    onCancel,
    onSubmit: (entered) => {
      const gramsFor = (group: ClassGroupKey) => Object.fromEntries(FOOD_ITEMS.flatMap((item) => (entered[keyOf(group, item)] === null ? [] : [[item, Number(entered[keyOf(group, item)])]])));
      return onSave({ name: String(entered.name), kheer: String(entered.kheer), sprouts: String(entered.sprouts), gramsPerChild: { "1-5": gramsFor("1-5"), "6-8": gramsFor("6-8") } });
    },
  });
}
