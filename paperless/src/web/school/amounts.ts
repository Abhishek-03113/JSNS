/* Grams per child and rates. Ready-made, so they are read-only until someone asks to change them. */
import { CLASS_GROUP_KEYS, type ClassGroupKey } from "../../school/attendance.ts";
import { formatDate } from "../../school/calendar.ts";
import { monthLabel, type MessageKey } from "../../school/i18n.ts";
import { STANDARD_ALLOWANCE } from "../../school/meals/defaultNorms.ts";
import { PULSES, SEASONINGS, type Dish, type FoodItem, type MealNorms } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import { el, toast } from "../lib/ui.ts";
import { button, chip, mealsHead, panel, run, table, type Cell, type SchoolPage, type Section } from "./page.ts";

interface AllowanceRow {
  label: MessageKey;
  items: readonly FoodItem[];
}
const ALLOWANCES: AllowanceRow[] = [
  { label: "food.rice", items: ["rice"] },
  { label: "amounts.pulse", items: PULSES },
  ...(["oil", "salt", "mirchi", "halad", "mohri", "jeera"] as const satisfies (typeof SEASONINGS)[number][]).map((item): AllowanceRow => ({ label: `food.${item}`, items: [item] })),
];

/** The one amount every dish uses, or null when dishes differ. */
export function commonAmount(dishes: Dish[], items: readonly FoodItem[], group: ClassGroupKey): number | null {
  const amounts = new Set(dishes.flatMap((dish) => items.flatMap((item) => dish.gramsPerChild[group][item] ?? [])));
  return amounts.size === 1 ? [...amounts][0]! : null;
}

export const amounts: Section = async (page, host) => {
  const { t, language } = page;
  const { account } = await page.get<MealView>(`/meals?month=${page.shown.month}`);
  const { norms } = account;
  const save = (next: MealNorms) => page.save("PUT", "/meals/norms", { month: account.month, norms: next });
  const from = t("amounts.saveFrom", { month: monthLabel(language, account.month) });

  const body = el("div", "workspace");
  const showValues = (isEditing: boolean) => body.replaceChildren(...amountsAndRates(page, norms, from, save, isEditing, showValues));
  showValues(false);
  host.append(mealsHead(page, "amounts"), el("p", undefined, `${t("amounts.intro")} ${t("report.inForceFrom", { date: formatDate(norms.effectiveFrom) })}.`), body);
};

function amountsAndRates(page: SchoolPage, norms: MealNorms, saveLabel: string, save: (next: MealNorms) => Promise<void>, isEditing: boolean, showValues: (isEditing: boolean) => void): HTMLElement[] {
  const { t } = page;
  const inputs: { input: HTMLInputElement; original: string; apply: (next: MealNorms, value: number) => void }[] = [];
  /** Plain text, or a grey box while editing. */
  const value = (name: string, amount: number | string, apply: (next: MealNorms, value: number) => void): HTMLElement => {
    if (!isEditing) return el("span", "num", String(amount));
    const input = el("input", "input count ready");
    Object.assign(input, { type: "number", inputMode: "decimal", min: "0", step: "any", value: String(amount), required: true });
    input.setAttribute("aria-label", name);
    inputs.push({ input, original: String(amount), apply });
    return input;
  };

  const rows = ALLOWANCES.flatMap(({ label, items }) => {
    const used = norms.dishes.some((dish) => items.some((item) => CLASS_GROUP_KEYS.some((group) => dish.gramsPerChild[group][item])));
    if (!used) return [];
    const values = CLASS_GROUP_KEYS.map((group) => ({ group, amount: commonAmount(norms.dishes, items, group), ready: STANDARD_ALLOWANCE[group][items[0]!] }));
    const first = inputs.length;
    const cells: Cell[] = values.map(({ group, amount }) =>
      amount === null
        ? el("span", "hint", t("amounts.mixed"))
        : value(`${t(label)}, ${t(`attendance.${group}`)}`, amount, (next, grams) => {
            for (const dish of next.dishes) for (const item of items) if (dish.gramsPerChild[group][item] !== undefined) dish.gramsPerChild[group][item] = grams;
          }),
    );
    const mine = inputs.slice(first);
    const isReady = values.every(({ amount, ready }) => amount === ready);
    const reset = () => mine.forEach(({ input }, i) => (input.value = String(values[i]!.ready)));
    const canReset = isEditing && !isReady && mine.length === values.length;
    return [{ cells: [t(label), ...cells, canReset ? button(t("action.reset"), reset, "link") : isReady ? chip(t("key.readyTag")) : chip(t("key.changedTag"), "done")] }];
  });
  const sheet = table([{ label: t("meals.grams") }, ...CLASS_GROUP_KEYS.map((group) => ({ label: t(`attendance.${group}`) })), { label: "", isDetail: !isEditing }], rows);

  const rates = panel(t("amounts.rates"));
  const rate = (label: string, amount: number, apply: (next: MealNorms, value: number) => void) => {
    const row = el("div", "fact");
    const figure = el("span");
    figure.append(value(label, amount, apply));
    row.append(el("span", undefined, label), figure);
    return row;
  };
  rates.append(
    ...CLASS_GROUP_KEYS.map((group) => rate(`${t("meals.costPerPlate")}, ${t(`attendance.${group}`)}`, norms.costPerPlate[group], (next, rupees) => (next.costPerPlate[group] = rupees))),
    rate(t("meals.cookHonorarium"), norms.cookHonorarium, (next, rupees) => (next.cookHonorarium = rupees)),
  );
  let effectiveFrom = norms.effectiveFrom;
  if (isEditing) {
    const row = el("label", "field");
    const input = el("input", "input ready");
    input.type = "date";
    input.value = effectiveFrom;
    input.onchange = () => input.value && (effectiveFrom = input.value);
    row.append(el("span", "stat-label", t("meals.effectiveFrom")), input);
    rates.append(row);
  }

  const foot = el("div", "row");
  if (!isEditing) foot.append(button(t("amounts.change"), () => showValues(true)));
  else {
    foot.append(
      button(
        saveLabel,
        (self) =>
          run(self, async () => {
            const wrong = inputs.find(({ input }) => input.value === "" || !input.checkValidity());
            for (const { input } of inputs) input.setAttribute("aria-invalid", String(input === wrong?.input));
            if (wrong) {
              wrong.input.focus();
              return toast(t("error.number"));
            }
            const changed = inputs.filter(({ input, original }) => input.value !== original);
            if (!changed.length && effectiveFrom === norms.effectiveFrom) return showValues(false);
            const next = structuredClone({ ...norms, effectiveFrom });
            for (const { input, apply } of changed) apply(next, Number(input.value));
            await save(next);
          }),
        "btn btn-primary",
      ),
      button(t("action.cancel"), () => showValues(false)),
    );
  }
  const split = el("div", "split");
  const main = el("div", "main");
  const side = el("div", "side");
  main.append(sheet, foot);
  side.append(rates);
  split.append(main, side);
  return [split];
}
