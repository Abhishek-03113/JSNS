/* Every dish the school cooks: its name, what is served with it, and the grams of each ingredient per child. */
import { CLASS_GROUP_KEYS, type ClassGroupKey } from "../../school/attendance.ts";
import { monthLabel, shortWeekdayLabel } from "../../school/i18n.ts";
import { STANDARD_ALLOWANCE } from "../../school/meals/defaultNorms.ts";
import { FOOD_ITEMS, PULSES, SEASONINGS, type Dish, type FoodItem, type MealNorms, type Quantities } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import { el } from "../lib/ui.ts";
import { commonAmount } from "./amounts.ts";
import { button, errorText, mealsHead, MENU_LETTERS, panel, run, selectInput, show, table, type SchoolPage, type Section } from "./page.ts";

const isSeasoning = (item: FoodItem) => (SEASONINGS as readonly FoodItem[]).includes(item);

export const recipes: Section = async (page, host) => {
  const { t, language } = page;
  const { account } = await page.get<MealView>(`/meals?month=${page.shown.month}`);
  const { norms } = account;
  const save = (next: MealNorms) => page.save("PUT", "/meals/norms", { month: account.month, norms: next });
  const saveLabel = t("amounts.saveFrom", { month: monthLabel(language, account.month) });
  const body = el("div", "workspace");

  const edit = (index: number | null) => {
    show(body, recipeForm(page, norms, index, saveLabel, save, list));
    body.scrollIntoView({ block: "nearest" });
  };
  /** The days that serve a dish, such as "Mon (A)". */
  const servedOn = (name: string) => norms.weekPlans.flatMap((plan, i) => plan.flatMap((dish, day) => (dish === name ? [`${shortWeekdayLabel(language, day + 1)} (${MENU_LETTERS[language][i]})`] : [])));
  function list() {
    const add = button(t("meals.addDish"), () => edit(null), "btn btn-primary");
    add.dataset.key = "add";
    const top = el("div", "field-head");
    top.append(el("p", "hint", t("recipes.hint")), add);
    const cards = el("div", "recipes");
    norms.dishes.forEach((dish, index) => {
      const card = panel();
      const days = servedOn(dish.name);
      const actions = el("div", "row");
      const change = button(t("action.edit"), () => edit(index));
      change.setAttribute("aria-label", `${t("action.edit")}, ${dish.name}`);
      change.dataset.key = `edit ${index}`;
      actions.append(change);
      if (!days.length) actions.append(button(t("action.remove"), (self) => run(self, () => save({ ...norms, dishes: norms.dishes.filter((other) => other !== dish) })), "link"));
      const main = FOOD_ITEMS.filter((item) => !isSeasoning(item) && CLASS_GROUP_KEYS.some((group) => dish.gramsPerChild[group][item]));
      const grams = main.map((item) => `${t(`food.${item}`)} ${CLASS_GROUP_KEYS.map((group) => dish.gramsPerChild[group][item] ?? 0).join(" / ")} g`);
      const text = el("div", "grow");
      text.append(el("h3", "section-title", dish.name), el("p", "hint", grams.join(", ")));
      const extras = [dish.kheer, dish.sprouts].filter(Boolean).join(", ");
      if (extras) text.append(el("p", "hint", `${t("recipes.with")}: ${extras}`));
      text.append(el("p", "hint", days.length ? days.join(", ") : t("recipes.notServed")));
      card.append(text, actions);
      cards.append(card);
    });
    show(body, top, cards);
  }
  host.append(mealsHead(page, "recipes"), body);
  list();
};

/** A new dish starts with rice and the usual seasonings, so only its dal or vegetable is missing. */
function newRecipe(norms: MealNorms): Dish {
  const usual = (group: ClassGroupKey): Quantities => Object.fromEntries((["rice", ...SEASONINGS] as const).map((item) => [item, commonAmount(norms.dishes, [item], group) ?? STANDARD_ALLOWANCE[group][item]!]));
  return { name: "", kheer: "", sprouts: "", gramsPerChild: { "1-5": usual("1-5"), "6-8": usual("6-8") } };
}

function recipeForm(page: SchoolPage, norms: MealNorms, index: number | null, saveLabel: string, save: (next: MealNorms) => Promise<void>, onCancel: () => void): HTMLElement {
  const { t } = page;
  const dish = index === null ? newRecipe(norms) : norms.dishes[index]!;
  const box = panel(t(index === null ? "recipes.new" : "recipes.edit"));

  const textInput = (key: "name" | "kheer" | "sprouts", label: string) => {
    const field = el("label", "field");
    const input = el("input", "input");
    input.value = dish[key];
    input.maxLength = 80;
    input.dataset.key = `recipe ${key}`;
    field.append(el("span", "stat-label", label), input);
    return { field, input };
  };
  const name = textInput("name", t("recipes.name"));
  const kheer = textInput("kheer", t("meals.kheer"));
  const sprouts = textInput("sprouts", t("meals.sprouts"));
  const names = el("div", "form-grid");
  names.append(name.field, kheer.field, sprouts.field);

  /** As typed, by ingredient. */
  const typed = new Map<FoodItem, Record<ClassGroupKey, string>>();
  const put = (item: FoodItem, grams: (group: ClassGroupKey) => number | undefined) => typed.set(item, { "1-5": String(grams("1-5") ?? ""), "6-8": String(grams("6-8") ?? "") });
  for (const item of FOOD_ITEMS) if (CLASS_GROUP_KEYS.some((group) => dish.gramsPerChild[group][item] !== undefined)) put(item, (group) => dish.gramsPerChild[group][item]);

  const sheet = el("div", "recipe-sheet");
  const draw = () => {
    const gramsInput = (item: FoodItem, group: ClassGroupKey) => {
      const input = el("input", "input count");
      Object.assign(input, { type: "number", inputMode: "decimal", min: "0", step: "any", value: typed.get(item)![group] });
      input.dataset.key = `grams ${item} ${group}`;
      input.setAttribute("aria-label", `${t(`food.${item}`)}, ${t(`attendance.${group}`)}, ${t("meals.grams")}`);
      input.oninput = () => (typed.get(item)![group] = input.value);
      return input;
    };
    const rows = FOOD_ITEMS.filter((item) => typed.has(item)).map((item) => {
      const remove = button(t("action.remove"), () => {
        typed.delete(item);
        draw();
      }, "link");
      remove.setAttribute("aria-label", `${t("action.remove")}, ${t(`food.${item}`)}`);
      return { cells: [t(`food.${item}`), ...CLASS_GROUP_KEYS.map((group) => gramsInput(item, group)), remove] };
    });
    const missing = FOOD_ITEMS.filter((item) => !typed.has(item));
    const pick = selectInput([{ value: "", label: t("recipes.addItem") }, ...missing.map((item) => ({ value: item, label: t(`food.${item}`) }))], "", (value) => {
      const item = value as FoodItem;
      const family: readonly FoodItem[] = (PULSES as readonly FoodItem[]).includes(item) ? PULSES : [item];
      put(item, (group) => commonAmount(norms.dishes, family, group) ?? STANDARD_ALLOWANCE[group][item]);
      draw();
    });
    pick.classList.add("ready", "recipe-add");
    pick.dataset.key = "add item";
    pick.setAttribute("aria-label", t("recipes.addItem"));
    sheet.replaceChildren(table([{ label: t("meals.grams") }, ...CLASS_GROUP_KEYS.map((group) => ({ label: t(`attendance.${group}`), isFill: true })), { label: "" }], rows), ...(missing.length ? [pick] : []));
  };
  draw();

  const problem = el("span", "note");
  problem.setAttribute("role", "alert");
  const submit = button(
    saveLabel,
    (self) => {
      const refuse = (text: string, control?: HTMLElement | null) => {
        problem.textContent = text;
        control?.focus();
      };
      problem.textContent = "";
      const title = name.input.value.trim();
      if (!title) return refuse(t("error.required"), name.input);
      if (norms.dishes.some((other, i) => i !== index && other.name === title)) return refuse(t("error.duplicate"), name.input);
      if (!typed.size) return refuse(t("recipes.needItem"));
      const wrong = [...sheet.querySelectorAll<HTMLInputElement>("input")].find((input) => input.value === "" || !input.checkValidity());
      if (wrong) return refuse(t("error.number"), wrong);
      const gramsFor = (group: ClassGroupKey): Quantities => Object.fromEntries([...typed].map(([item, grams]) => [item, Number(grams[group])]));
      const next: Dish = { name: title, kheer: kheer.input.value.trim(), sprouts: sprouts.input.value.trim(), gramsPerChild: { "1-5": gramsFor("1-5"), "6-8": gramsFor("6-8") } };
      void run(self, () => save(withDish(norms, index, next)).catch((error) => {
        refuse(errorText(error, t));
        throw error;
      }));
    },
    "btn btn-primary",
  );
  submit.dataset.key = "save";
  const foot = el("div", "row");
  foot.append(submit, button(t("action.cancel"), onCancel), problem);
  box.oninput = () => (problem.textContent = "");
  box.append(names, sheet, el("p", "hint", t("recipes.after")), foot);
  return box;
}

/** Puts a new or edited dish in the norms; a new name follows through to the weekly menus. */
function withDish(norms: MealNorms, index: number | null, dish: Dish): MealNorms {
  if (index === null) return { ...norms, dishes: [...norms.dishes, dish] };
  const oldName = norms.dishes[index]!.name;
  return { ...norms, dishes: norms.dishes.with(index, dish), weekPlans: norms.weekPlans.map((plan) => plan.map((name) => (name === oldName ? dish.name : name))) };
}
