/* The store room: what came, what was cooked and what is left, in kilograms. */
import { CLASS_GROUP_KEYS, type ClassGroupKey } from "../../school/attendance.ts";
import { firstDateOf, formatDate, lastDateOf, today } from "../../school/calendar.ts";
import { dayLabel, type MessageKey } from "../../school/i18n.ts";
import { roundNoise, type StockEntryKind } from "../../school/meals/accounts.ts";
import { FOOD_ITEMS, SEASONINGS, type FoodItem, type Quantities } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import type { StockRecord } from "../../school/store.ts";
import { el } from "../lib/ui.ts";
import { button, dateInput, errorText, labelled, mealsHead, panel, run, selectInput, show, shown, table, type SchoolPage, type Section } from "./page.ts";

const KINDS: { kind: StockEntryKind; label: MessageKey }[] = [
  { kind: "received", label: "meals.received" },
  { kind: "purchased", label: "meals.purchased" },
  { kind: "spoiled", label: "meals.spoiled" },
  { kind: "requested", label: "meals.requested" },
  { kind: "opening", label: "stock.count" },
];
/** Belong to the month as a whole, so they take no date. */
const MONTHLY: StockEntryKind[] = ["opening", "requested"];

interface Draft {
  kind: StockEntryKind;
  date: string;
  /** As typed. */
  quantities: Partial<Record<FoodItem, string>>;
  editing: StockRecord | null;
}
/** Entries typed but not saved, by school, month and class group. */
const drafts = new Map<string, Draft>();
let chosenGroup: ClassGroupKey | null = null;
let isShowingAll = false;

const kilograms = (quantity: number) => quantity.toLocaleString("en-IN", { maximumFractionDigits: 3 });

export const stock: Section = async (page, host) => {
  const { t } = page;
  const { account } = await page.get<MealView>(`/meals?month=${shown.month}`);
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
  const { t, language } = page;
  const figures = account.groups[group];
  const firstDate = firstDateOf(account.month);
  const lastDate = lastDateOf(account.month);
  const isCounted = figures.entries.length > 0 || Object.values(figures.opening).some(Boolean);
  const key = `${page.school.id} ${account.month} ${group}`;
  const fresh = (kind: StockEntryKind): Draft => ({ kind, date: today() < firstDate ? firstDate : today() > lastDate ? lastDate : today(), quantities: {}, editing: null });
  const draft = drafts.get(key) ?? fresh(isCounted ? "received" : "opening");
  drafts.set(key, draft);

  const typedIn = (item: FoodItem) => Number(draft.quantities[item] || 0);
  const isTyped = (item: FoodItem) => (draft.quantities[item] ?? "") !== "";
  /** With what is typed, as it will be once saved. */
  const preview = (item: FoodItem) => {
    const replaced = (kind: StockEntryKind) => (draft.editing?.kind === kind ? (draft.editing.quantities[item] ?? 0) : 0);
    const added = (kind: StockEntryKind) => (draft.kind === kind ? typedIn(item) : 0) - replaced(kind);
    const opening = draft.kind === "opening" && hasTyped() ? typedIn(item) : figures.opening[item];
    return roundNoise(opening + figures.received[item] + added("received") + figures.purchased[item] + added("purchased") - figures.spoiled[item] - added("spoiled") - figures.used[item]);
  };
  const hasTyped = () => FOOD_ITEMS.some(isTyped);

  const planned = new Set(account.days.flatMap((day) => (day.dish ? Object.keys(account.norms.dishes.find((dish) => dish.name === day.dish)?.gramsPerChild[group] ?? {}) : [])));
  const isMain = (item: FoodItem) => (!(SEASONINGS as readonly FoodItem[]).includes(item) && planned.has(item)) || isTyped(item);
  const rest = FOOD_ITEMS.filter((item) => !isMain(item));
  const items = isShowingAll ? FOOD_ITEMS : FOOD_ITEMS.filter(isMain);

  const save = button(
    t("action.save"),
    (self) =>
      run(self, async () => {
        const quantities: Quantities = Object.fromEntries(FOOD_ITEMS.filter(isTyped).map((item) => [item, Number(draft.quantities[item])]));
        const body = { kind: draft.kind, classGroup: group, date: MONTHLY.includes(draft.kind) ? firstDate : draft.date, quantities };
        try {
          await page.send(draft.editing ? "PUT" : "POST", draft.editing ? `/meals/stock/${draft.editing.id}` : "/meals/stock", body);
        } catch (error) {
          note.textContent = errorText(error, t);
          throw error;
        }
        drafts.delete(key);
        await page.refresh("state.saved");
      }),
    "btn btn-primary",
  );
  save.dataset.key = "save";
  const note = el("span", "hint", t("stock.leaveEmpty"));
  note.setAttribute("role", "status");

  const balances = new Map<FoodItem, HTMLElement>();
  const update = () => {
    for (const [item, cell] of balances) {
      const balance = preview(item);
      const isKnown = isCounted || hasTyped();
      cell.textContent = isKnown ? kilograms(balance) : "–";
      cell.className = isKnown && balance < 0 ? "note" : "";
    }
    save.disabled = !hasTyped();
  };
  const rows = items.map((item) => {
    const input = el("input", "input count");
    Object.assign(input, { type: "number", inputMode: "decimal", min: "0", step: "any", value: draft.quantities[item] ?? "" });
    input.dataset.key = item;
    input.setAttribute("aria-label", `${t(`food.${item}`)}, ${t("meals.kg")}`);
    input.oninput = () => {
      draft.quantities[item] = input.value;
      update();
    };
    const balance = el("span");
    balances.set(item, balance);
    const amount = (quantity: number) => (quantity ? kilograms(quantity) : "–");
    return { cells: [t(`food.${item}`), input, ...(isCounted ? [amount(figures.opening[item])] : []), amount(roundNoise(figures.received[item] + figures.purchased[item])), amount(figures.spoiled[item]), amount(figures.used[item]), balance] };
  });
  const openingLabel = t("stock.openingOn", { date: dayLabel(language, firstDate) });
  const kindLabel = KINDS.find(({ kind }) => kind === draft.kind)!.label;
  const sheet = table(
    [
      { label: t("stock.item") },
      { label: draft.kind === "opening" ? openingLabel : t(kindLabel), isFill: true },
      ...(isCounted ? [{ label: draft.kind === "opening" ? t("meals.opening") : openingLabel, isNumber: true, isDetail: true }] : []),
      { label: t("stock.added"), isNumber: true, isDetail: true },
      { label: t("meals.spoiled"), isNumber: true, isDetail: true },
      { label: t("stock.cooked"), isNumber: true, isDetail: true },
      { label: t("meals.closing"), isNumber: true },
    ],
    rows,
  );
  sheet.dataset.tour = "stock";

  const filters = el("div", "filters");
  const kind = selectInput(KINDS.map(({ kind, label }) => ({ value: kind, label: t(label) })), draft.kind, (value) => {
    draft.kind = value as StockEntryKind;
    redraw();
  });
  kind.dataset.key = "kind";
  kind.classList.add("ready");
  filters.append(labelled(t("stock.what"), kind));
  if (!MONTHLY.includes(draft.kind)) {
    const date = dateInput(draft.date, (value) => (draft.date = value));
    date.min = firstDate;
    date.max = lastDate;
    date.classList.add("ready");
    filters.append(labelled(t("attendance.date"), date));
  }

  const foot = el("div", "row");
  foot.append(save);
  if (draft.editing) {
    foot.append(
      button(t("action.cancel"), () => {
        drafts.delete(key);
        redraw();
      }),
    );
  }
  if (rest.length || isShowingAll) {
    const more = button(isShowingAll ? t("stock.hideRest") : t("stock.showRest", { count: rest.length }), () => {
      isShowingAll = !isShowingAll;
      redraw();
    });
    more.dataset.key = "more";
    foot.append(more);
  }
  foot.append(note);
  update();

  const content: HTMLElement[] = [];
  if (!isCounted) {
    const first = el("div");
    first.append(el("h2", "section-title", t("stock.firstTitle")), el("p", "hint", t("stock.firstHint", { date: dayLabel(language, firstDate) })));
    content.push(first);
  }
  const short = isCounted ? FOOD_ITEMS.filter((item) => figures.closing[item] < 0).map((item) => t(`food.${item}`)) : [];
  if (short.length) content.push(el("p", "warn-line", t("meals.shortage", { items: short.join(", ") })));
  if (draft.editing) content.push(el("p", "warn-line", t("stock.editing", { date: formatDate(draft.editing.date) })));
  content.push(filters, sheet, foot);

  const entries = (figures.entries as StockRecord[]).toSorted((a, b) => a.date.localeCompare(b.date));
  if (entries.length) content.push(entryList(page, entries, (entry) => {
    drafts.set(key, { kind: entry.kind, date: entry.date, editing: entry, quantities: Object.fromEntries(Object.entries(entry.quantities).map(([item, quantity]) => [item, String(quantity)])) });
    redraw();
    window.scrollTo({ top: 0 });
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
    text.append(el("b", undefined, `${formatDate(entry.date)}, ${t(KINDS.find(({ kind }) => kind === entry.kind)!.label)}`), el("p", "hint", quantities.join(", ")));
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
