/* Every dish the school cooks and the stock items each one uses. How much of an item goes on a plate is set once, under amounts and rates. */
import { byClassGroup, CLASS_GROUP_KEYS } from "../../school/attendance.ts";
import { monthLabel, shortWeekdayLabel } from "../../school/i18n.ts";
import { rationOf, STANDARD_ALLOWANCE } from "../../school/meals/defaultNorms.ts";
import { FOOD_ITEMS, SEASONINGS, type Dish, type FoodItem, type MealNorms, type Quantities } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import { el } from "../lib/ui.ts";
import { button, errorText, mealsHead, MENU_LETTERS, panel, run, show, type SchoolPage, type Section } from "./page.ts";

const uses = (dish: Dish, item: FoodItem) => CLASS_GROUP_KEYS.some((group) => dish.gramsPerChild[group][item] !== undefined);

export const dishes: Section = async (page, host) => {
  const { t, language } = page;
  const { account } = await page.get<MealView>(`/meals?month=${page.shown.month}`);
  const { norms } = account;
  const save = (next: MealNorms) => page.save("PUT", "/meals/norms", { month: account.month, norms: next });
  const saveLabel = t("amounts.saveFrom", { month: monthLabel(language, account.month) });
  const body = el("div", "workspace");

  const edit = (index: number | null) => {
    show(body, dishForm(page, norms, index, saveLabel, save, list));
    body.scrollIntoView({ block: "nearest" });
  };
  /** The days that serve a dish, such as "Mon (A)". */
  const servedOn = (name: string) => norms.weekPlans.flatMap((plan, i) => plan.flatMap((dish, day) => (dish === name ? [`${shortWeekdayLabel(language, day + 1)} (${MENU_LETTERS[language][i]})`] : [])));
  function list() {
    const add = button(t("dishes.add"), () => edit(null), "btn btn-primary");
    add.dataset.key = "add";
    const top = el("div", "field-head");
    top.append(el("p", "hint", t("dishes.hint")), add);
    const cards = el("div", "dishes");
    norms.dishes.forEach((dish, index) => {
      const card = panel();
      const days = servedOn(dish.name);
      const actions = el("div", "row");
      const change = button(t("action.edit"), () => edit(index));
      change.setAttribute("aria-label", `${t("action.edit")}, ${dish.name}`);
      change.dataset.key = `edit ${index}`;
      actions.append(change);
      if (!days.length) actions.append(button(t("action.remove"), (self) => run(self, () => save({ ...norms, dishes: norms.dishes.filter((other) => other !== dish) })), "link"));
      const text = el("div", "grow");
      text.append(el("h3", "section-title", dish.name), el("p", "hint", FOOD_ITEMS.filter((item) => uses(dish, item)).map((item) => t(`food.${item}`)).join(", ")));
      const extras = [dish.kheer, dish.sprouts].filter(Boolean).join(", ");
      if (extras) text.append(el("p", "hint", `${t("dishes.with")}: ${extras}`));
      text.append(el("p", "hint", `${t("nav.meals")}: ${days.length ? days.join(", ") : t("dishes.notServed")}`));
      card.append(text, actions);
      cards.append(card);
    });
    show(body, top, cards);
  }
  host.append(mealsHead(page, "dishes"), body);
  list();
};

function dishForm(page: SchoolPage, norms: MealNorms, index: number | null, saveLabel: string, save: (next: MealNorms) => Promise<void>, onCancel: () => void): HTMLElement {
  const { t } = page;
  const dish = index === null ? null : norms.dishes[index]!;
  const box = panel(t(dish ? "dishes.edit" : "dishes.new"));

  const textInput = (key: "name" | "kheer" | "sprouts", label: string) => {
    const field = el("label", "field");
    const input = el("input", "input");
    input.value = dish?.[key] ?? "";
    input.maxLength = 80;
    input.dataset.key = `dish ${key}`;
    field.append(el("span", "stat-label", label), input);
    return { field, input };
  };
  const name = textInput("name", t("dishes.name"));
  const kheer = textInput("kheer", t("meals.kheer"));
  const sprouts = textInput("sprouts", t("meals.sprouts"));
  const names = el("div", "form-grid");
  names.append(name.field, kheer.field, sprouts.field);

  /** A new dish starts with rice and the seasonings every dish has. */
  const isUsual = (item: FoodItem) => item === "rice" || (SEASONINGS as readonly FoodItem[]).includes(item);
  const items = el("fieldset", "dish-items");
  items.append(el("legend", undefined, t("dishes.items")));
  const ticks = new Map(
    FOOD_ITEMS.map((item) => {
      const tick = el("input");
      tick.type = "checkbox";
      tick.checked = dish ? uses(dish, item) : isUsual(item);
      tick.dataset.key = `item ${item}`;
      const label = el("label", "check");
      label.append(tick, el("span", undefined, t(`food.${item}`)));
      items.append(label);
      return [item, tick];
    }),
  );

  const problem = el("span", "note");
  problem.setAttribute("role", "alert");
  box.oninput = () => (problem.textContent = "");
  const submit = button(
    saveLabel,
    (self) => {
      const refuse = (text: string, control?: HTMLElement) => {
        problem.textContent = text;
        control?.focus();
      };
      const title = name.input.value.trim();
      if (!title) return refuse(t("error.required"), name.input);
      if (norms.dishes.some((other, i) => i !== index && other.name === title)) return refuse(t("error.duplicate"), name.input);
      const chosen = FOOD_ITEMS.filter((item) => ticks.get(item)!.checked);
      if (!chosen.length) return refuse(t("dishes.needItem"));
      const gramsPerChild = byClassGroup((group): Quantities => Object.fromEntries(chosen.map((item) => [item, rationOf(norms, group, item) ?? dish?.gramsPerChild[group][item] ?? STANDARD_ALLOWANCE[group][item]!])));
      const next: Dish = { name: title, kheer: kheer.input.value.trim(), sprouts: sprouts.input.value.trim(), gramsPerChild };
      void run(self, () =>
        save(withDish(norms, index, next)).catch((error) => {
          refuse(errorText(error, t));
          throw error;
        }),
      );
    },
    "btn btn-primary",
  );
  submit.dataset.key = "save";
  const foot = el("div", "row");
  foot.append(submit, button(t("action.cancel"), onCancel), problem);
  box.append(names, items, el("p", "hint", t("dishes.rationHint")), foot);
  return box;
}

/** Puts a new or edited dish in the norms; a new name follows through to the weekly menus. */
function withDish(norms: MealNorms, index: number | null, dish: Dish): MealNorms {
  if (index === null) return { ...norms, dishes: [...norms.dishes, dish] };
  const oldName = norms.dishes[index]!.name;
  return { ...norms, dishes: norms.dishes.with(index, dish), weekPlans: norms.weekPlans.map((plan) => plan.map((name) => (name === oldName ? dish.name : name))) };
}
