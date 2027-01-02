/* Grams per plate and rates. Ready-made, so they are read-only until someone asks to change them. */
import { byClassGroup, CLASS_GROUP_KEYS } from "../../school/attendance.ts";
import { formatDate } from "../../school/calendar.ts";
import { monthLabel } from "../../school/i18n.ts";
import { rationOf, STANDARD_ALLOWANCE } from "../../school/meals/defaultNorms.ts";
import { FOOD_ITEMS, type MealNorms } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import { FieldDrafts } from "../lib/drafts.ts";
import { button } from "../ui/button.ts";
import { box, el, show } from "../ui/dom.ts";
import { datePicker } from "../ui/datePicker.ts";
import { field, numberInput } from "../ui/field.ts";
import { chip, fact, headRow, hint, panel, split } from "../ui/layout.ts";
import { saveBar } from "../ui/save.ts";
import { table, type Cell } from "../ui/table.ts";
import { mealsHead } from "./mealsHead.ts";
import type { Section, SchoolPage } from "./page.ts";

/** Figures typed but not saved, by name. There is a draft, even an empty one, while the page is being edited. */
type Draft = Record<string, string>;
const drafts = new FieldDrafts<string>("amounts");
const EFFECTIVE_FROM = "effectiveFrom";

/** One figure that can be changed. */
interface Figure {
  key: string;
  label: string;
  /** null while older records have dishes that differ. */
  value: number | null;
  /** Nothing of an item would take it out of its dishes, which is done on the dish itself. */
  min?: number;
  apply: (next: MealNorms, value: number) => void;
}

export const amounts: Section = async (page, host) => {
  const { account } = await page.get<MealView>(`/meals?month=${page.shown.month}`);
  const key = `${page.school.id}.${page.shown.month}`;
  const body = box("workspace");
  const draw = () => show(body, ...figuresPage(page, account.norms, drafts.get(key), { key, draw }));
  host.append(mealsHead(page, "amounts"), body);
  draw();
};

function figuresPage(page: SchoolPage, norms: MealNorms, draft: Draft | null, { key, draw }: { key: string; draw: () => void }): HTMLElement[] {
  const { t, language } = page;
  const isEditing = draft !== null;
  const typed: Draft = { ...draft };
  const shown: { figure: Figure; input: HTMLInputElement }[] = [];
  const setDraft = (next: Draft | null) => {
    if (next) drafts.set(key, next);
    else drafts.delete(key);
    draw();
  };
  const type = (name: string, value: string, original: string) => {
    if (value === original) delete typed[name];
    else typed[name] = value;
    drafts.set(key, typed);
    bar.update({ isDirty: Object.keys(typed).length > 0 });
  };
  /** Plain text, or a grey box while editing. */
  const cell = (figure: Figure): HTMLElement => {
    const original = String(figure.value ?? "");
    if (!isEditing) return figure.value === null ? hint(t("amounts.mixed")) : el("span", "num", original);
    const input = numberInput(typed[figure.key] ?? original, (value) => type(figure.key, value, original), { key: figure.key, describe: figure.label, min: figure.min, isReady: true });
    shown.push({ figure, input });
    return input;
  };

  const rows = FOOD_ITEMS.map((item) => {
    const label = t(`food.${item}`);
    const figures = CLASS_GROUP_KEYS.map((group): Figure => ({
      key: `${item} ${group}`,
      label: `${label}, ${t(`attendance.${group}`)}`,
      value: rationOf(norms, group, item),
      min: 0.001,
      apply(next, grams) {
        next.allowance ??= byClassGroup(() => ({}));
        next.allowance[group][item] = grams;
        for (const dish of next.dishes) if (dish.gramsPerChild[group][item] !== undefined) dish.gramsPerChild[group][item] = grams;
      },
    }));
    const isReady = CLASS_GROUP_KEYS.every((group, i) => figures[i]!.value === STANDARD_ALLOWANCE[group][item]);
    const reset = () => {
      CLASS_GROUP_KEYS.forEach((group, i) => type(figures[i]!.key, String(STANDARD_ALLOWANCE[group][item]), String(figures[i]!.value ?? "")));
      draw();
    };
    const state: Cell = isReady ? chip(t("key.readyTag")) : isEditing ? button(t("action.reset"), reset, { variant: "link" }) : chip(t("key.changedTag"), "done");
    return { cells: [label, ...figures.map(cell), state] };
  });
  const sheet = table([{ label: t("meals.grams") }, ...CLASS_GROUP_KEYS.map((group) => ({ label: t(`attendance.${group}`) })), { label: "", isDetail: !isEditing }], rows);

  const rates: Figure[] = [
    ...CLASS_GROUP_KEYS.map((group): Figure => ({ key: `cost ${group}`, label: `${t("meals.costPerPlate")}, ${t(`attendance.${group}`)}`, value: norms.costPerPlate[group], apply: (next, rupees) => (next.costPerPlate[group] = rupees) })),
    { key: "honorarium", label: t("meals.cookHonorarium"), value: norms.cookHonorarium, apply: (next, rupees) => (next.cookHonorarium = rupees) },
  ];
  const since = datePicker(typed[EFFECTIVE_FROM] ?? norms.effectiveFrom, (value) => type(EFFECTIVE_FROM, value, norms.effectiveFrom), { key: EFFECTIVE_FROM, describe: t("meals.effectiveFrom") });
  const bar = saveBar({
    label: t("amounts.saveFrom", { month: monthLabel(language, page.shown.month) }),
    after: [button(t("action.cancel"), () => setDraft(null))],
    async onSave() {
      const wrong = shown.find(({ figure, input }) => (input.value === "" && figure.value !== null) || !input.checkValidity());
      for (const { input } of shown) input.setAttribute("aria-invalid", String(input === wrong?.input));
      if (wrong) {
        wrong.input.focus();
        bar.update({ isDirty: true, note: `${wrong.figure.label}: ${t("error.number")}` });
        return false;
      }
      const next = structuredClone({ ...norms, effectiveFrom: typed[EFFECTIVE_FROM] ?? norms.effectiveFrom });
      for (const { figure, input } of shown) if (typed[figure.key]) figure.apply(next, Number(input.value));
      const sent = { ...typed };
      const originals = { ...Object.fromEntries(shown.map(({ figure }) => [figure.key, String(figure.value ?? "")])), [EFFECTIVE_FROM]: norms.effectiveFrom };
      await page.send("PUT", "/meals/norms", { month: page.shown.month, norms: next });
      // Without a draft, editing was cancelled meanwhile.
      if (drafts.get(key)) drafts.settleFields(key, sent, originals);
      await page.refresh("state.saved");
    },
  });
  bar.update({ isDirty: Object.keys(typed).length > 0 });

  const intro = hint(t("report.inForceFrom", { date: formatDate(norms.effectiveFrom) }));
  return [
    headRow(intro, !isEditing && button(t("action.edit"), () => setDraft({}), { variant: "primary", key: "edit" })),
    split([sheet], [panel(t("amounts.rates"), ...rates.map((figure) => fact(figure.label, cell(figure))), isEditing && field(t("meals.effectiveFrom"), since))]),
    ...(isEditing ? [bar.element] : []),
  ];
}
