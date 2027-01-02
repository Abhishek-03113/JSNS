/* The month's stock, laid out like the register: what remained, what came and went, and what is left, in kilograms. */
import { CLASS_GROUP_KEYS, type ClassGroupKey } from "../../school/attendance.ts";
import { firstDateOf, formatDate, lastDateOf, today } from "../../school/calendar.ts";
import type { MessageKey } from "../../school/i18n.ts";
import { roundNoise, type StockEntryKind } from "../../school/meals/accounts.ts";
import { FOOD_ITEMS, type FoodItem, type Quantities } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import type { StockRecord } from "../../school/store.ts";
import { DraftStore } from "../lib/drafts.ts";
import { button } from "../ui/button.ts";
import { confirmDialog } from "../ui/dialog.ts";
import { box, el, nest, row, setFigure, show } from "../ui/dom.ts";
import { datePicker } from "../ui/datePicker.ts";
import { labelled, numberInput } from "../ui/field.ts";
import { headRow, hint, itemRow, panel, tabs } from "../ui/layout.ts";
import { run, saveBar } from "../ui/save.ts";
import { moveByKeys, table, type Cell, type Column } from "../ui/table.ts";
import { mealsHead } from "./mealsHead.ts";
import type { Section, SchoolPage } from "./page.ts";

export const STOCK_LABELS: Record<StockEntryKind, MessageKey> = { opening: "stock.remaining", received: "meals.received", purchased: "meals.purchased", spoiled: "meals.spoiled", requested: "meals.requested" };
const DATED = ["received", "purchased", "spoiled"] as const satisfies StockEntryKind[];
const KINDS: StockEntryKind[] = ["opening", ...DATED, "requested"];

/** One column of boxes: an entry already saved, or a new one. */
interface Entry {
  savedId: string | null;
  date: string;
  /** As typed. */
  quantities: Partial<Record<FoodItem, string>>;
}
/** Columns changed but not saved, by month and class group. */
const drafts = new DraftStore<Partial<Record<StockEntryKind, Entry>>>("stock");

const kilograms = (quantity: number) => quantity.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const asTyped = (quantities: Quantities): Entry["quantities"] => Object.fromEntries(FOOD_ITEMS.filter((item) => quantities[item]).map((item) => [item, String(quantities[item])]));
const isTyped = ({ quantities }: Entry, item: FoodItem) => (quantities[item] ?? "") !== "";
const hasAny = (entry: Entry) => FOOD_ITEMS.some((item) => isTyped(entry, item));
const quantitiesOf = (entry: Entry): Quantities => Object.fromEntries(FOOD_ITEMS.filter((item) => isTyped(entry, item)).map((item) => [item, Number(entry.quantities[item])]));

export const stock: Section = async (page, host) => {
  const { t, shown } = page;
  const { account } = await page.get<MealView>(`/meals?month=${shown.month}`);
  const inUse = CLASS_GROUP_KEYS.filter((group) => account.groups[group].strength || account.groups[group].entries.length || Object.values(account.groups[group].opening).some(Boolean));
  const offered = inUse.length ? inUse : CLASS_GROUP_KEYS;
  const group = shown.group && offered.includes(shown.group) ? shown.group : offered[0]!;
  const groups = tabs(t("attendance.group"), offered.map((key) => ({ key, label: t(`attendance.${key}`) })), group, (key) => page.look({ group: key as ClassGroupKey }));
  const body = box("workspace");
  nest(host, mealsHead(page, "stock"), offered.length > 1 && groups, body);
  new StockSheet(page, account, group, body).draw();
};

/** The sheet of one class group, with what is typed in it. */
class StockSheet {
  private readonly figures;
  private readonly entries: StockRecord[];
  private readonly key: string;
  private readonly changed: Partial<Record<StockEntryKind, Entry>>;
  private readonly firstDate: string;
  private readonly lastDate: string;
  /** Remaining stock came from the month before. */
  private readonly isCarried: boolean;

  constructor(
    private readonly page: SchoolPage,
    account: MealView["account"],
    private readonly group: ClassGroupKey,
    private readonly body: HTMLElement,
  ) {
    this.figures = account.groups[group];
    this.entries = (this.figures.entries as StockRecord[]).toSorted((a, b) => a.date.localeCompare(b.date));
    this.key = `${page.school.id}.${account.month}.${group}`;
    this.firstDate = firstDateOf(account.month);
    this.lastDate = lastDateOf(account.month);
    this.isCarried = !this.entries.some((entry) => entry.kind === "opening") && Object.values(this.figures.opening).some(Boolean);
    this.changed = drafts.get(this.key) ?? {};
    // A draft of an entry that has been removed has nothing left to change.
    for (const kind of KINDS) {
      const savedId = this.changed[kind]?.savedId;
      if (savedId && !this.entries.some((entry) => entry.id === savedId)) delete this.changed[kind];
    }
  }

  private load = (saved: StockRecord): Entry => ({ savedId: saved.id, date: saved.date, quantities: asTyped(saved.quantities) });
  private blank(): Entry {
    const date = today() < this.firstDate ? this.firstDate : today() > this.lastDate ? this.lastDate : today();
    return { savedId: null, date, quantities: {} };
  }
  /** What a column shows: its draft, or its latest entry ready to be corrected. */
  private column(kind: StockEntryKind): Entry {
    const draft = this.changed[kind];
    if (draft) return draft;
    const last = this.entries.findLast((entry) => entry.kind === kind);
    if (last) return this.load(last);
    return kind === "opening" ? { ...this.blank(), quantities: asTyped(this.figures.opening) } : this.blank();
  }
  /** Filled by hand in the first month, or when it is being corrected. */
  private get isOpeningFilled() {
    return !this.isCarried || this.changed.opening !== undefined;
  }
  /** Quantities of this kind in the month's other entries, such as an earlier delivery. */
  private others(kind: StockEntryKind, item: FoodItem) {
    const { savedId } = this.column(kind);
    return roundNoise(this.entries.filter((entry) => entry.kind === kind && entry.id !== savedId).reduce((sum, entry) => sum + (entry.quantities[item] ?? 0), 0));
  }
  /** With what is typed, as it will be once saved. */
  private balance(item: FoodItem): number {
    const typed = (kind: StockEntryKind) => Number(this.column(kind).quantities[item] || 0);
    const total = (kind: StockEntryKind) => typed(kind) + this.others(kind, item);
    const opening = this.isOpeningFilled ? typed("opening") : this.figures.opening[item];
    return roundNoise(opening + total("received") + total("purchased") - total("spoiled") - this.figures.used[item]);
  }

  private keep(kind: StockEntryKind, entry: Entry) {
    const saved = this.entries.find(({ id }) => id === entry.savedId);
    const before = saved ? this.load(saved) : this.blank();
    const isSame = FOOD_ITEMS.every((item) => (entry.quantities[item] ?? "") === (before.quantities[item] ?? "")) && (!saved || entry.date === before.date);
    if (isSame) delete this.changed[kind];
    else this.changed[kind] = entry;
    this.store();
  }
  private store() {
    if (Object.keys(this.changed).length) drafts.set(this.key, this.changed);
    else drafts.delete(this.key);
  }
  /** Puts another entry in its column. */
  private choose(kind: StockEntryKind, entry: Entry) {
    this.changed[kind] = entry;
    this.store();
    this.draw();
  }

  private save = async () => {
    const { page, group, changed } = this;
    let count = 0;
    try {
      for (const kind of KINDS) {
        const entry = changed[kind];
        if (!entry) continue;
        const quantities = quantitiesOf(entry);
        const path = entry.savedId ? `/meals/stock/${entry.savedId}` : "/meals/stock";
        // An emptied column is an entry taken back. Empty remaining stock says the store room was empty.
        if (kind !== "opening" && !hasAny(entry)) {
          if (entry.savedId) await page.send("DELETE", path);
        } else {
          const date = (DATED as readonly StockEntryKind[]).includes(kind) ? entry.date : this.firstDate;
          await page.send(entry.savedId ? "PUT" : "POST", path, { kind, classGroup: group, date, quantities });
        }
        // If a later column fails, the ones already saved aren't sent again.
        delete changed[kind];
        this.store();
        count++;
      }
    } catch (error) {
      if (count) page.redraw();
      throw error;
    }
    await page.refresh("state.saved");
  };

  draw() {
    const { page, figures } = this;
    const { t } = page;
    const isOpeningFilled = this.isOpeningFilled;
    const columns = new Map(KINDS.map((kind) => [kind, this.column(kind)]));
    const balances = new Map(FOOD_ITEMS.map((item) => [item, el("b")]));

    const input = (kind: StockEntryKind, item: FoodItem): HTMLElement => {
      const entry = columns.get(kind)!;
      const control = numberInput(
        entry.quantities[item] ?? "",
        (value) => {
          entry.quantities[item] = value;
          this.keep(kind, entry);
          update();
        },
        { key: `${kind} ${item}`, describe: `${t(`food.${item}`)}, ${t(STOCK_LABELS[kind])}, ${t("meals.kg")}` },
      );
      const earlier = this.others(kind, item);
      return earlier ? nest(el("span", "stock-box"), control, el("small", "muted", `+ ${kilograms(earlier)}`)) : control;
    };
    const filled = (kind: StockEntryKind): Column & { cell: (item: FoodItem) => Cell } => ({ label: t(STOCK_LABELS[kind]), isFill: true, cell: (item) => input(kind, item) });
    const layout: (Column & { cell: (item: FoodItem) => Cell })[] = [
      { label: t("meals.item"), cell: (item) => t(`food.${item}`) },
      isOpeningFilled ? filled("opening") : { label: t("stock.remaining"), cell: (item) => kilograms(figures.opening[item]) },
      ...DATED.map(filled),
      { label: t("stock.used"), isNumber: true, cell: (item) => kilograms(figures.used[item]) },
      { label: t("stock.newBalance"), isNumber: true, cell: (item) => balances.get(item)! },
      filled("requested"),
    ];
    const sheet = table(layout, FOOD_ITEMS.map((item) => ({ cells: layout.map(({ cell }) => cell(item)) })));
    sheet.classList.add("stock-sheet");

    const dates = DATED.map((kind) => {
      const entry = columns.get(kind)!;
      const control = datePicker(
        entry.date,
        (date) => {
          entry.date = date;
          this.keep(kind, entry);
          update();
        },
        { min: this.firstDate, max: this.lastDate, describe: t("stock.dateOf", { kind: t(STOCK_LABELS[kind]) }), key: `date ${kind}` },
      );
      return { entry, element: labelled(t("stock.dateOf", { kind: t(STOCK_LABELS[kind]) }), control) };
    });
    const dateRow = box("filters", ...dates.map(({ element }) => element));
    const shortage = el("p", "warn-line");
    shortage.setAttribute("role", "status");
    const bar = saveBar({ label: t("action.save"), onSave: this.save });

    const update = () => {
      const isKnown = this.entries.length > 0 || this.isCarried || Object.values(this.changed).some(hasAny);
      const short: string[] = [];
      for (const [item, cell] of balances) {
        const balance = this.balance(item);
        setFigure(cell, kilograms(balance));
        cell.classList.toggle("note", isKnown && balance < 0);
        if (isKnown && balance < 0) short.push(`${t(`food.${item}`)} ${kilograms(-balance)} ${t("meals.kgShort")}`);
      }
      // Only a warning: the register has to be able to say what happened.
      shortage.hidden = !short.length;
      shortage.textContent = t("meals.shortage", { items: short.join(", ") });
      for (const { entry, element } of dates) element.hidden = !hasAny(entry);
      dateRow.hidden = dates.every(({ element }) => element.hidden);
      const isDirty = KINDS.some((kind) => {
        const entry = this.changed[kind];
        return entry && (kind === "opening" || entry.savedId !== null || hasAny(entry));
      });
      bar.update({ isDirty, note: isDirty ? undefined : t("stock.leaveEmpty") });
    };
    update();
    moveByKeys(sheet, () => bar.element.querySelector<HTMLElement>("button:not([disabled])"));

    const correct = button(t("stock.correct"), () => this.choose("opening", this.column("opening")), { variant: "link" });
    const another = this.column("received").savedId && row(button(t("stock.another"), () => this.choose("received", this.blank())));
    show(this.body, headRow(hint(t(isOpeningFilled ? "stock.openingHint" : "stock.carriedHint")), !isOpeningFilled && correct), sheet, shortage, dateRow, another || null, bar.element, this.entryList(sheet));
  }

  private entryList(sheet: HTMLElement): HTMLElement | null {
    const { page, entries } = this;
    const { t } = page;
    if (!entries.length) return null;
    const rows = entries.map((entry) => {
      const name = `${formatDate(entry.date)}, ${t(STOCK_LABELS[entry.kind])}`;
      const detail = FOOD_ITEMS.filter((item) => entry.quantities[item]).map((item) => `${t(`food.${item}`)} ${entry.quantities[item]}`).join(", ");
      const edit = button(t("action.edit"), () => {
        this.choose(entry.kind, this.load(entry));
        sheet.scrollIntoView({ block: "center" });
      }, { variant: "link", describe: `${t("action.edit")}, ${name}` });
      const remove = button(t("action.remove"), async (self) => {
        if (await confirmDialog({ title: name, text: `${detail}. ${t("stock.removeConfirm")}`, confirm: t("action.remove") })) void run(self, () => page.save("DELETE", `/meals/stock/${entry.id}`, undefined, "state.removed"));
      }, { variant: "link", describe: `${t("action.remove")}, ${name}` });
      return itemRow(name, detail, edit, remove);
    });
    return panel(t("meals.entries"), box("rows", ...rows));
  }
}
