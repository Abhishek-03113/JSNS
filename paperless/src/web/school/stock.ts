/* The month's stock: a form, opened when needed, to add what came or went, the entries made, and the register they add up to. */
import { CLASS_GROUP_KEYS, type ClassGroupKey } from "../../school/attendance.ts";
import { firstDateOf, formatDate, lastDateOf, today } from "../../school/calendar.ts";
import type { MessageKey } from "../../school/i18n.ts";
import type { StockEntryKind } from "../../school/meals/accounts.ts";
import { FOOD_ITEMS, type FoodItem, type Quantities } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import type { StockRecord } from "../../school/store.ts";
import { DraftStore } from "../lib/drafts.ts";
import { button } from "../ui/button.ts";
import { datePicker } from "../ui/datePicker.ts";
import { confirmDialog } from "../ui/dialog.ts";
import { box, el, nest, row, show } from "../ui/dom.ts";
import { field, numberInput, selectInput } from "../ui/field.ts";
import { sectionTitle, tabs } from "../ui/layout.ts";
import { run } from "../ui/save.ts";
import { table } from "../ui/table.ts";
import { mealsHead } from "./mealsHead.ts";
import type { Section, SchoolPage } from "./page.ts";
import { stockRegister } from "./stockRegister.ts";

/** In the order of the workbook. A month has one request and one previous balance, and any number of the others. */
const KINDS: StockEntryKind[] = ["received", "purchased", "spoiled", "requested", "opening"];
const isDated = (kind: StockEntryKind) => kind !== "requested" && kind !== "opening";
export const stockKindLabel = (kind: StockEntryKind): MessageKey => `stock.${kind}`;

/** What the form holds: a saved entry being corrected, or a new one. */
interface Entry {
  /** Chosen here for a new one, so that trying again after a lost answer doesn't add it twice. */
  id: string;
  isNew: boolean;
  kind: StockEntryKind;
  date: string;
  /** As typed. */
  quantities: Partial<Record<FoodItem, string>>;
}
const drafts = new DraftStore<Entry>("stockEntry");

const asTyped = (quantities: Quantities): Entry["quantities"] => Object.fromEntries(FOOD_ITEMS.filter((item) => quantities[item]).map((item) => [item, String(quantities[item])]));
const quantityOf = (entry: Entry, item: FoodItem) => Number(entry.quantities[item] || 0);
const load = ({ id, kind, date, quantities }: StockRecord): Entry => ({ id, isNew: false, kind, date, quantities: asTyped(quantities) });

export const stock: Section = async (page, host) => {
  const { t, shown } = page;
  const { account } = await page.get<MealView>(`/meals?month=${shown.month}`);
  const inUse = CLASS_GROUP_KEYS.filter((group) => account.groups[group].strength || account.groups[group].entries.length || Object.values(account.groups[group].opening).some(Boolean));
  const offered = inUse.length ? inUse : CLASS_GROUP_KEYS;
  const group = shown.group && offered.includes(shown.group) ? shown.group : offered[0]!;
  const groups = tabs(t("attendance.group"), offered.map((key) => ({ key, label: t(`attendance.${key}`) })), group, (key) => page.look({ group: key as ClassGroupKey }));
  groups.classList.add("class-tabs");
  const hasTabs = offered.length > 1;
  const body = box("workspace");
  nest(host, mealsHead(page, "stock"), hasTabs ? groups : sectionTitle(t(`attendance.${group}`)), body);
  new StockPage(page, account, group, body).draw();
};

/** The stock of one class group in one month. */
class StockPage {
  private readonly figures;
  private readonly entries: StockRecord[];
  private readonly draftKey: string;
  private readonly firstDate: string;
  private readonly lastDate: string;
  /** Something is known about the stock: an entry, or a balance from the month before. */
  private readonly isStarted: boolean;
  private entry: Entry;
  /** The form is showing. It starts that way only when something in it isn't saved. */
  private isOpen: boolean;

  constructor(
    private readonly page: SchoolPage,
    account: MealView["account"],
    private readonly group: ClassGroupKey,
    private readonly body: HTMLElement,
  ) {
    this.figures = account.groups[group];
    this.entries = (this.figures.entries as StockRecord[]).toSorted((a, b) => a.date.localeCompare(b.date));
    this.draftKey = `${page.school.id}.${account.month}.${group}`;
    this.firstDate = firstDateOf(account.month);
    this.lastDate = lastDateOf(account.month);
    this.isStarted = this.entries.length > 0 || Object.values(this.figures.opening).some(Boolean);
    const draft = drafts.get(this.draftKey);
    // A draft of an entry that has been removed has nothing left to change.
    this.isOpen = draft !== null && (draft.isNew || this.isSaved(draft));
    this.entry = this.isOpen ? draft! : this.fresh();
  }
  private isSaved = (entry: Entry) => this.entries.some(({ id }) => id === entry.id);

  /** The first thing a school fills is its previous balance. After that it is mostly deliveries. */
  private fresh = (): Entry => this.start(this.isStarted ? "received" : "opening");
  /** A new entry of this kind, or the month's one request or previous balance to correct. */
  private start(kind: StockEntryKind): Entry {
    const saved = isDated(kind) ? undefined : this.entries.find((entry) => entry.kind === kind);
    if (saved) return load(saved);
    const date = today() < this.firstDate ? this.firstDate : today() > this.lastDate ? this.lastDate : today();
    return { id: crypto.randomUUID(), isNew: true, kind, date, quantities: kind === "opening" ? asTyped(this.figures.opening) : {} };
  }
  /** Changes what the entry is. What was typed moves along, for when the wrong one was chosen first. */
  private changeKind(kind: StockEntryKind) {
    const { id, kind: before, quantities } = this.entry;
    const isSaved = this.isSaved(this.entry);
    // A delivery saved as a loss by mistake is corrected, not added again.
    if (isSaved && isDated(before) && isDated(kind)) return this.edit({ ...this.entry, kind });
    const next = this.start(kind);
    const typed = isSaved || before === "opening" ? {} : Object.fromEntries(Object.entries(quantities).filter(([, kilograms]) => kilograms));
    this.edit({ ...next, id: next.isNew && !isSaved ? id : next.id, quantities: { ...next.quantities, ...typed } });
  }
  private edit(entry: Entry) {
    drafts.delete(this.draftKey);
    this.entry = entry;
    this.draw();
  }

  private save = async () => {
    const { page, entry, group } = this;
    const sent = structuredClone(entry);
    drafts.set(this.draftKey, entry);
    const quantities = Object.fromEntries(FOOD_ITEMS.filter((item) => quantityOf(entry, item) > 0).map((item) => [item, quantityOf(entry, item)]));
    const isSaved = this.isSaved(entry);
    await page.send(isSaved ? "PUT" : "POST", isSaved ? `/meals/stock/${entry.id}` : "/meals/stock", { id: entry.id, kind: entry.kind, classGroup: group, date: isDated(entry.kind) ? entry.date : this.firstDate, quantities });
    // What was typed meanwhile becomes a correction of the entry just saved.
    drafts.settle(this.draftKey, sent);
    await page.refresh("state.saved");
  };

  draw() {
    const { page } = this;
    const register = stockRegister(page, this.figures, this.isStarted);
    const form = this.form(() => register.update({ id: this.entry.id, kind: this.entry.kind, quantityOf: (item) => quantityOf(this.entry, item) }));
    show(this.body, this.formPanel(form), this.entryList(), ...register.elements);
  }

  private formPanel(form: HTMLFormElement): HTMLElement {
    const { t } = this.page;
    const part = nest(el("details", "panel setting"), nest(el("summary"), el("b", "grow", t("stock.enter"))), box("setting-body", sectionTitle(t("stock.title")), form));
    part.open = this.isOpen;
    part.ontoggle = () => (this.isOpen = part.open);
    return part;
  }

  private form(onChange: () => void): HTMLFormElement {
    const { entry, page } = this;
    const { t } = page;
    const isSaved = this.isSaved(entry);
    const form = el("form", "stock-form");
    form.noValidate = true;
    const submit = button(t(isSaved ? "action.save" : "action.add"), () => {}, { variant: "primary", key: "save" });
    submit.type = "submit";

    const update = () => {
      // An empty previous balance says the store room was empty. Any other empty entry says nothing.
      const canBeEmpty = entry.kind === "opening" && this.isStarted;
      submit.disabled = !canBeEmpty && !FOOD_ITEMS.some((item) => quantityOf(entry, item) > 0);
      onChange();
    };
    const changed = () => {
      if (isSaved || Object.values(entry.quantities).some(Boolean)) drafts.set(this.draftKey, entry);
      else drafts.delete(this.draftKey);
      update();
    };

    const kind = selectInput(KINDS.map((value) => ({ value, label: t(stockKindLabel(value)) })), entry.kind, (value) => this.changeKind(value as StockEntryKind), { key: "stock kind" });
    const dateLabel = t(entry.kind === "spoiled" ? "stock.spoiledOn" : "stock.receivedOn");
    const pickDate = (date: string) => {
      entry.date = date;
      changed();
    };
    const date = isDated(entry.kind) && field(dateLabel, datePicker(entry.date, pickDate, { min: this.firstDate, max: this.lastDate, describe: dateLabel, key: "stock date" }));
    const boxes = FOOD_ITEMS.map((item) => {
      const type = (kilograms: string) => {
        entry.quantities[item] = kilograms;
        changed();
      };
      return field(t(`food.${item}`), numberInput(entry.quantities[item] ?? "", type, { key: `stock ${item}` }));
    });
    const cancel = isSaved && button(t("action.cancel"), () => {
      this.isOpen = false;
      this.edit(this.fresh());
    });
    nest(form, box("stock-what", field(t("stock.kind"), kind), date), box("stock-boxes", ...boxes), row(submit, cancel));

    // Enter goes to the next box instead of sending a half-filled form.
    form.onkeydown = (event) => {
      if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
      event.preventDefault();
      const inputs = [...form.querySelectorAll<HTMLInputElement>(".stock-boxes input")];
      (inputs[inputs.indexOf(event.target) + (event.shiftKey ? -1 : 1)] ?? submit).focus();
    };
    form.oninput = ({ target }) => target instanceof HTMLInputElement && target.setAttribute("aria-invalid", String(!target.checkValidity()));
    form.onsubmit = (event) => {
      event.preventDefault();
      const wrong = form.querySelector<HTMLInputElement>("input:invalid");
      if (wrong) wrong.focus();
      else if (!submit.disabled) void run(submit, this.save);
    };
    update();
    return form;
  }

  private entryList(): HTMLElement | null {
    const { page, entries } = this;
    const { t } = page;
    if (!entries.length) return null;
    const rows = entries.map((entry) => {
      const kind = t(stockKindLabel(entry.kind));
      const name = `${formatDate(entry.date)}, ${kind}`;
      const items = FOOD_ITEMS.filter((item) => entry.quantities[item]).map((item) => `${t(`food.${item}`)} ${entry.quantities[item]}`).join(", ");
      const edit = button(t("action.edit"), () => {
        this.isOpen = true;
        this.edit(load(entry));
        this.body.querySelector(".stock-form")?.scrollIntoView({ block: "center" });
      }, { variant: "link", describe: `${t("action.edit")}, ${name}` });
      const remove = button(t("action.remove"), async (self) => {
        if (await confirmDialog({ title: name, text: `${items}. ${t("stock.removeConfirm")}`, confirm: t("action.remove") })) void run(self, () => page.save("DELETE", `/meals/stock/${entry.id}`, undefined, "state.removed"));
      }, { variant: "link", describe: `${t("action.remove")}, ${name}` });
      return { cells: [formatDate(entry.date), kind, items, row(edit, remove)] };
    });
    const list = table([{ label: t("attendance.date") }, { label: t("stock.kind") }, { label: t("stock.item") }, { label: "" }], rows);
    list.classList.add("stock-entries");
    return list;
  }
}
