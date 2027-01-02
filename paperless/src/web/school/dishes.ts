/* Every dish the school cooks and the stock items each one uses. How much of an item goes on a plate is set once, under amounts and rates. */
import { byClassGroup, CLASS_GROUP_KEYS } from "../../school/attendance.ts";
import { monthLabel, shortWeekdayLabel } from "../../school/i18n.ts";
import { rationOf, STANDARD_ALLOWANCE } from "../../school/meals/defaultNorms.ts";
import { FOOD_ITEMS, SEASONINGS, type Dish, type FoodItem, type MealNorms, type Quantities } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import { DraftStore } from "../lib/drafts.ts";
import { button } from "../ui/button.ts";
import { confirmDialog } from "../ui/dialog.ts";
import { box, el, nest, row, show } from "../ui/dom.ts";
import { checkbox, field, textInput } from "../ui/field.ts";
import { headRow, hint, panel } from "../ui/layout.ts";
import { run, saveBar } from "../ui/save.ts";
import { mealsHead, MENU_LETTERS, saveNorms } from "./mealsHead.ts";
import type { Section, SchoolPage } from "./page.ts";

/** The dish being made or changed. */
interface Draft {
  /** Tells this one from another opened later. */
  id: string;
  /** The name it has now. null is a new dish. */
  editing: string | null;
  name: string;
  kheer: string;
  sprouts: string;
  items: FoodItem[];
}
const drafts = new DraftStore<Draft>("dish");
const draftKey = ({ school, shown }: SchoolPage) => `${school.id}.${shown.month}`;

const itemsOf = (dish: Dish) => FOOD_ITEMS.filter((item) => CLASS_GROUP_KEYS.some((group) => dish.gramsPerChild[group][item] !== undefined));
/** A new dish starts with rice and the seasonings every dish has. */
const newDish = (): Draft => ({ id: crypto.randomUUID(), editing: null, name: "", kheer: "", sprouts: "", items: ["rice", ...SEASONINGS] });
const editDish = (dish: Dish): Draft => ({ id: crypto.randomUUID(), editing: dish.name, name: dish.name, kheer: dish.kheer, sprouts: dish.sprouts, items: itemsOf(dish) });

export const dishes: Section = async (page, host) => {
  const { account } = await page.get<MealView>(`/meals?month=${page.shown.month}`);
  const { norms } = account;
  const body = box("workspace");
  const open = (draft: Draft) => {
    drafts.set(draftKey(page), draft);
    draw();
    body.querySelector<HTMLElement>("input")?.focus();
  };
  const close = () => {
    drafts.delete(draftKey(page));
    draw();
  };
  const draw = () => {
    const draft = drafts.get(draftKey(page));
    const isThere = draft && (draft.editing === null || norms.dishes.some((dish) => dish.name === draft.editing));
    show(body, ...(isThere ? dishForm(page, norms, draft, close) : dishList(page, norms, open)));
  };
  host.append(mealsHead(page, "dishes"), body);
  draw();
};

function dishList(page: SchoolPage, norms: MealNorms, open: (draft: Draft) => void): HTMLElement[] {
  const { t, language } = page;
  /** The days that serve a dish, such as "Mon (A)". */
  const servedOn = (name: string) => norms.weekPlans.flatMap((plan, i) => plan.flatMap((dish, day) => (dish === name ? [`${shortWeekdayLabel(language, day + 1)} (${MENU_LETTERS[language][i]})`] : [])));
  const remove = (dish: Dish) =>
    button(
      t("action.remove"),
      async (self) => {
        if (!(await confirmDialog({ title: dish.name, text: t("dishes.removeConfirm"), confirm: t("action.remove") }))) return;
        void run(self, () => saveNorms(page, { ...norms, dishes: norms.dishes.filter((other) => other !== dish) }));
      },
      { variant: "link", describe: `${t("action.remove")}, ${dish.name}` },
    );
  const cards = norms.dishes.map((dish, index) => {
    const days = servedOn(dish.name);
    const extras = [dish.kheer, dish.sprouts].filter(Boolean).join(", ");
    return panel(
      undefined,
      box(
        "grow",
        el("h3", "section-title", dish.name),
        hint(itemsOf(dish).map((item) => t(`food.${item}`)).join(", ")),
        extras && hint(`${t("dishes.with")}: ${extras}`),
        hint(`${t("nav.meals")}: ${days.length ? days.join(", ") : t("dishes.notServed")}`),
      ),
      row(button(t("action.edit"), () => open(editDish(dish)), { key: `edit ${index}`, describe: `${t("action.edit")}, ${dish.name}` }), !days.length && remove(dish)),
    );
  });
  return [row(button(t("dishes.add"), () => open(newDish()), { variant: "primary", key: "add" })), box("dishes", ...cards)];
}

function dishForm(page: SchoolPage, norms: MealNorms, draft: Draft, close: () => void): HTMLElement[] {
  const { t, language } = page;
  const before = norms.dishes.find((dish) => dish.name === draft.editing);
  const clean = JSON.stringify({ ...(before ? editDish(before) : newDish()), id: draft.id });
  const problem = el("span", "note");
  problem.setAttribute("role", "alert");
  const changed = () => {
    drafts.set(draftKey(page), draft);
    problem.textContent = "";
    bar.update({ isDirty: JSON.stringify(draft) !== clean });
  };

  const text = (key: "name" | "kheer" | "sprouts") =>
    textInput(draft[key], (value) => {
      draft[key] = value;
      changed();
    }, { key: `dish ${key}`, maxLength: 80 });
  const name = text("name");
  const names = box("form-grid", field(t("dishes.name"), name), field(t("meals.kheer"), text("kheer")), field(t("meals.sprouts"), text("sprouts")));

  const items = nest(el("fieldset", "dish-items"), el("legend", undefined, t("dishes.items")));
  for (const item of FOOD_ITEMS) {
    const { element, input } = checkbox(t(`food.${item}`), draft.items.includes(item), { key: `item ${item}` });
    input.onchange = () => {
      draft.items = FOOD_ITEMS.filter((other) => (other === item ? input.checked : draft.items.includes(other)));
      changed();
    };
    items.append(element);
  }

  const refuse = (reason: string, control?: HTMLElement): false => {
    problem.textContent = reason;
    control?.focus();
    return false;
  };
  const bar = saveBar({
    label: t("amounts.saveFrom", { month: monthLabel(language, page.shown.month) }),
    after: [button(t("action.cancel"), close), problem],
    async onSave() {
      const title = draft.name.trim();
      if (!title) return refuse(t("error.required"), name);
      if (norms.dishes.some((other) => other !== before && other.name === title)) return refuse(t("error.duplicate"), name);
      if (!draft.items.length) return refuse(t("dishes.needItem"));
      const sent = structuredClone(draft);
      const next = withDish(norms, before, { name: title, kheer: draft.kheer.trim(), sprouts: draft.sprouts.trim(), gramsPerChild: gramsOf(norms, before, draft.items) });
      await page.send("PUT", "/meals/norms", { month: page.shown.month, norms: next });
      const kept = drafts.settle(draftKey(page), sent);
      // Changes made meanwhile are to the dish as it is now.
      if (kept?.id === draft.id) drafts.set(draftKey(page), { ...kept, editing: title });
      await page.refresh("state.saved");
    },
  });
  bar.update({ isDirty: JSON.stringify(draft) !== clean });
  return [panel(t(before ? "dishes.edit" : "dishes.new"), names, items), bar.element];
}

/** An item the dish already has keeps its grams, also where only one class group gets it. An added one gets the usual grams. */
function gramsOf(norms: MealNorms, before: Dish | undefined, items: FoodItem[]): Dish["gramsPerChild"] {
  const had = before ? itemsOf(before) : [];
  return byClassGroup((group): Quantities => {
    const grams: Quantities = {};
    for (const item of items) {
      const amount = had.includes(item) ? before!.gramsPerChild[group][item] : (rationOf(norms, group, item) ?? STANDARD_ALLOWANCE[group][item]);
      if (amount !== undefined) grams[item] = amount;
    }
    return grams;
  });
}

/** Puts a new or edited dish in the norms; a new name follows through to the weekly menus. */
function withDish(norms: MealNorms, before: Dish | undefined, dish: Dish): MealNorms {
  if (!before) return { ...norms, dishes: [...norms.dishes, dish] };
  return {
    ...norms,
    dishes: norms.dishes.map((other) => (other === before ? dish : other)),
    weekPlans: norms.weekPlans.map((plan) => plan.map((name) => (name === before.name ? dish.name : name))),
  };
}
