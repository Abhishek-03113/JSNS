/* The month's grain, laid out like the register: last month's balance, what came and went, and what is left, in kilograms. */
import { CLASS_GROUP_KEYS, type ClassGroupKey } from "../../school/attendance.ts";
import { firstDateOf, formatDate, lastDateOf, today } from "../../school/calendar.ts";
import type { MessageKey } from "../../school/i18n.ts";
import { roundNoise, type StockEntryKind } from "../../school/meals/accounts.ts";
import { FOOD_ITEMS, SEASONINGS, type FoodItem, type Quantities } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import type { StockRecord } from "../../school/store.ts";
import { el } from "../lib/ui.ts";
import { button, dateInput, errorText, labelled, mealsHead, panel, run, show, table, type Cell, type Column, type SchoolPage, type Section } from "./page.ts";

const LABELS: Record<StockEntryKind, MessageKey> = { opening: "stock.lastMonth", received: "meals.received", purchased: "meals.purchased", spoiled: "meals.spoiled", requested: "meals.requested" };
/** The columns filled every month. */
const FILLED = ["received", "purchased", "spoiled", "requested"] as const satisfies StockEntryKind[];
/** The rest belong to the month as a whole, so they take no date. */
const DATED: StockEntryKind[] = ["received", "purchased", "spoiled"];

/** One column of boxes: an entry already saved, or a new one. */
interface Entry {
  saved: StockRecord | null;
  date: string;
  /** As typed. */
  quantities: Partial<Record<FoodItem, string>>;
}
/** Columns changed but not saved, by school, month and class group. */
const drafts = new Map<string, Map<StockEntryKind, Entry>>();
let chosenGroup: ClassGroupKey | null = null;
let isShowingAll = false;

const kilograms = (quantity: number) => quantity.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const asTyped = (quantities: Quantities): Entry["quantities"] => Object.fromEntries(FOOD_ITEMS.filter((item) => quantities[item]).map((item) => [item, String(quantities[item])]));
const isTyped = ({ quantities }: Entry, item: FoodItem) => (quantities[item] ?? "") !== "";
const quantitiesOf = (entry: Entry): Quantities => Object.fromEntries(FOOD_ITEMS.filter((item) => isTyped(entry, item)).map((item) => [item, Number(entry.quantities[item])]));

export const stock: Section = async (page, host) => {
  const { t } = page;
  const { account } = await page.get<MealView>(`/meals?month=${page.shown.month}`);
  const groups = CLASS_GROUP_KEYS.filter((group) => account.groups[group].strength || account.groups[group].entries.length || Object.values(account.groups[group].opening).some(Boolean));
  const offered = groups.length ? groups : CLASS_GROUP_KEYS;
  const body = el("div", "workspace");
  const draw = () => {
    const group = chosenGroup && offered.includes(chosenGroup) ? chosenGroup : offered[0]!;
    const tabs = el("div", "tabs");
    tabs.setAttribute("role", "group");
    tabs.setAttribute("aria-label", t("attendance.group"));
    for (const option of offered) {
      const tab = button(t(`attendance.${option}`), () => {
        chosenGroup = option;
        draw();
      }, "tab");
      tab.dataset.key = `group ${option}`;
      tab.setAttribute("aria-pressed", String(option === group));
      tabs.append(tab);
    }
    show(body, ...(offered.length > 1 ? [tabs] : []), ...groupStock(page, account, group, draw));
  };
  host.append(mealsHead(page, "stock"), body);
  draw();
};

function groupStock(page: SchoolPage, account: MealView["account"], group: ClassGroupKey, redraw: () => void): HTMLElement[] {
  const { t } = page;
  const figures = account.groups[group];
  const firstDate = firstDateOf(account.month);
  const lastDate = lastDateOf(account.month);
  const defaultDate = today() < firstDate ? firstDate : today() > lastDate ? lastDate : today();
  const entries = (figures.entries as StockRecord[]).toSorted((a, b) => a.date.localeCompare(b.date));
  const key = `${page.school.id} ${account.month} ${group}`;
  const changed = drafts.get(key) ?? new Map<StockEntryKind, Entry>();
  drafts.set(key, changed);
  // A draft of an entry that has been removed has nothing left to change.
  for (const [kind, { saved }] of changed) if (saved && !entries.some((entry) => entry.id === saved.id)) changed.delete(kind);

  const load = (saved: StockRecord): Entry => ({ saved, date: saved.date, quantities: asTyped(saved.quantities) });
  const blank = (): Entry => ({ saved: null, date: defaultDate, quantities: {} });
  /** A column shows its latest entry, ready to be corrected. */
  const fromSaved = (kind: StockEntryKind): Entry => {
    const last = entries.findLast((entry) => entry.kind === kind);
    if (last) return load(last);
    return kind === "opening" ? { ...blank(), date: firstDate, quantities: asTyped(figures.opening) } : blank();
  };
  const columns = new Map(([...FILLED, "opening"] as const).map((kind) => [kind as StockEntryKind, changed.get(kind) ?? fromSaved(kind)]));
  const column = (kind: StockEntryKind) => columns.get(kind)!;
  const isCarried = !entries.some((entry) => entry.kind === "opening") && Object.values(figures.opening).some(Boolean);
  const isOpeningFilled = !isCarried || changed.has("opening");

  const typed = (kind: StockEntryKind, item: FoodItem) => Number(column(kind).quantities[item] || 0);
  /** Quantities of this kind in the month's other entries, such as an earlier delivery. */
  const others = (kind: StockEntryKind, item: FoodItem) => roundNoise(entries.filter((entry) => entry.kind === kind && entry.id !== column(kind).saved?.id).reduce((sum, entry) => sum + (entry.quantities[item] ?? 0), 0));
  const total = (kind: StockEntryKind, item: FoodItem) => typed(kind, item) + others(kind, item);
  const openingOf = (item: FoodItem) => (isOpeningFilled ? typed("opening", item) : figures.opening[item]);
  /** With what is typed, as it will be once saved. */
  const balanceOf = (item: FoodItem) => roundNoise(openingOf(item) + total("received", item) + total("purchased", item) - total("spoiled", item) - figures.used[item]);

  const keep = (kind: StockEntryKind) => {
    const entry = column(kind);
    const before = entry.saved ? load(entry.saved) : blank();
    const isSame = FOOD_ITEMS.every((item) => (entry.quantities[item] ?? "") === (before.quantities[item] ?? "")) && (!entry.saved || entry.date === before.date);
    if (isSame) changed.delete(kind);
    else changed.set(kind, entry);
    update();
  };
  /** Puts another entry in its column. */
  const choose = (kind: StockEntryKind, entry: Entry) => {
    changed.set(kind, entry);
    redraw();
  };

  const planned = new Set(account.days.flatMap((day) => (day.dish ? Object.keys(account.norms.dishes.find((dish) => dish.name === day.dish)?.gramsPerChild[group] ?? {}) : [])));
  const isMain = (item: FoodItem) => !(SEASONINGS as readonly FoodItem[]).includes(item) && (planned.has(item) || [...columns.values()].some((entry) => isTyped(entry, item)) || figures.closing[item] !== 0);
  const rest = FOOD_ITEMS.filter((item) => !isMain(item));
  const items = isShowingAll ? FOOD_ITEMS : FOOD_ITEMS.filter(isMain);

  const note = el("span", "hint", t("stock.leaveEmpty"));
  note.setAttribute("role", "status");
  const save = button(
    t("action.save"),
    (self) =>
      run(self, async () => {
        const count = changed.size;
        try {
          for (const [kind, entry] of changed) {
            const quantities = quantitiesOf(entry);
            const path = entry.saved ? `/meals/stock/${entry.saved.id}` : "/meals/stock";
            // An emptied column is an entry taken back. An empty opening balance says the store room was empty.
            if (kind !== "opening" && !Object.keys(quantities).length) {
              if (entry.saved) await page.send("DELETE", path);
            } else await page.send(entry.saved ? "PUT" : "POST", path, { kind, classGroup: group, date: DATED.includes(kind) ? entry.date : firstDate, quantities });
            // If a later column fails, the ones already saved aren't sent again.
            changed.delete(kind);
          }
        } catch (error) {
          note.textContent = errorText(error, t);
          if (changed.size < count) page.redraw();
          throw error;
        }
        await page.refresh("state.saved");
      }),
    "btn btn-primary",
  );
  save.dataset.key = "save";

  const box = (kind: StockEntryKind, item: FoodItem): HTMLElement => {
    const input = el("input", "input count");
    Object.assign(input, { type: "number", inputMode: "decimal", min: "0", step: "any", value: column(kind).quantities[item] ?? "" });
    input.dataset.key = `${kind} ${item}`;
    input.setAttribute("aria-label", `${t(`food.${item}`)}, ${t(LABELS[kind])}, ${t("meals.kg")}`);
    input.oninput = () => {
      column(kind).quantities[item] = input.value;
      keep(kind);
    };
    const earlier = others(kind, item);
    if (!earlier) return input;
    const both = el("span", "stock-box");
    both.append(input, el("small", "muted", `+ ${kilograms(earlier)}`));
    return both;
  };
  const balances = new Map(items.map((item) => [item, el("b")]));
  const layout: (Column & { cell: (item: FoodItem) => Cell })[] = [
    { label: t("meals.item"), cell: (item) => t(`food.${item}`) },
    { label: t("stock.lastMonth"), isFill: isOpeningFilled, cell: (item) => (isOpeningFilled ? box("opening", item) : kilograms(figures.opening[item])) },
    ...(["received", "purchased", "spoiled"] as const).map((kind) => ({ label: t(LABELS[kind]), isFill: true, cell: (item: FoodItem) => box(kind, item) })),
    { label: t("stock.cooked"), isNumber: true, cell: (item) => kilograms(figures.used[item]) },
    { label: t("meals.closing"), isNumber: true, cell: (item) => balances.get(item)! },
    { label: t("meals.requested"), isFill: true, cell: (item) => box("requested", item) },
  ];
  const sheet = table(layout, items.map((item) => ({ cells: layout.map(({ cell }) => cell(item)) })));
  sheet.classList.add("stock-sheet");
  // On phones every item is a card, so its boxes carry the column names.
  for (const row of sheet.querySelectorAll("tbody tr")) row.querySelectorAll("td").forEach((cell, i) => (cell.dataset.label = layout[i]!.label));

  const dates = el("div", "filters");
  const dateFields = new Map(
    (["received", "purchased", "spoiled"] as const).map((kind) => {
      const input = dateInput(column(kind).date, (value) => {
        column(kind).date = value;
        keep(kind);
      });
      input.min = firstDate;
      input.max = lastDate;
      input.classList.add("ready");
      const field = labelled(t("stock.dateOf", { kind: t(LABELS[kind]) }), input);
      dates.append(field);
      return [kind, field];
    }),
  );
  function update() {
    for (const [item, cell] of balances) {
      const balance = balanceOf(item);
      cell.textContent = kilograms(balance);
      cell.className = balance < 0 ? "note" : "";
    }
    for (const [kind, field] of dateFields) field.hidden = !FOOD_ITEMS.some((item) => isTyped(column(kind), item));
    dates.hidden = [...dateFields.values()].every((field) => field.hidden);
    save.disabled = ![...changed].some(([kind, entry]) => kind === "opening" || entry.saved || FOOD_ITEMS.some((item) => isTyped(entry, item)));
  }
  update();

  const foot = el("div", "row stock-foot");
  foot.append(save, note);
  const extras = el("div", "row");
  if (column("received").saved) extras.append(button(t("stock.another"), () => choose("received", blank())));
  if (rest.length || isShowingAll) {
    const more = button(isShowingAll ? t("stock.hideRest") : t("stock.showRest", { count: rest.length }), () => {
      isShowingAll = !isShowingAll;
      redraw();
    });
    more.dataset.key = "more";
    extras.append(more);
  }

  const intro = el("div", "field-head");
  intro.append(el("p", "hint", t(isOpeningFilled ? "stock.openingHint" : "stock.carriedHint")));
  if (!isOpeningFilled) intro.append(button(t("stock.correct"), () => choose("opening", column("opening")), "link"));
  const content: HTMLElement[] = [intro];
  const short = entries.length || isCarried ? FOOD_ITEMS.filter((item) => figures.closing[item] < 0).map((item) => t(`food.${item}`)) : [];
  if (short.length) content.push(el("p", "warn-line", t("meals.shortage", { items: short.join(", ") })));
  content.push(sheet, dates, extras, foot);
  if (entries.length) content.push(entryList(page, entries, (entry) => {
    choose(entry.kind, load(entry));
    sheet.scrollIntoView({ block: "center" });
  }));
  return content;
}

function entryList(page: SchoolPage, entries: StockRecord[], onEdit: (entry: StockRecord) => void): HTMLElement {
  const { t } = page;
  const box = panel(t("meals.entries"));
  const list = el("div", "rows");
  for (const entry of entries) {
    const row = el("div", "item-row");
    const text = el("div", "grow");
    const quantities = FOOD_ITEMS.filter((item) => entry.quantities[item]).map((item) => `${t(`food.${item}`)} ${entry.quantities[item]}`);
    text.append(el("b", undefined, `${formatDate(entry.date)}, ${t(LABELS[entry.kind])}`), el("p", "hint", quantities.join(", ")));
    row.append(
      text,
      button(t("action.edit"), () => onEdit(entry), "link"),
      button(t("action.remove"), (self) => run(self, () => page.save("DELETE", `/meals/stock/${entry.id}`, undefined, "state.removed")), "link"),
    );
    list.append(row);
  }
  box.append(list);
  return box;
}
