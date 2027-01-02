/* The month's stock for every item, laid out like the register of the workbook. */
import { roundNoise, type StockEntryKind } from "../../school/meals/accounts.ts";
import { FOOD_ITEMS, type FoodItem } from "../../school/meals/norms.ts";
import type { MealView } from "../../school/service.ts";
import type { StockRecord } from "../../school/store.ts";
import { el, nest, setFigure } from "../ui/dom.ts";
import { table } from "../ui/table.ts";
import type { SchoolPage } from "./page.ts";

type Figures = MealView["account"]["groups"]["1-5"];
/** An entry being filled in: it counts at once, in place of its saved version. */
export interface StockPreview {
  savedId: string | null;
  kind: StockEntryKind;
  quantityOf(item: FoodItem): number;
}
const COLUMNS = ["opening", "received", "purchased", "spoiled", "used", "closing"] as const;
/** The first item under each heading. */
const SECTIONS: [FoodItem, "stock.food" | "stock.spices"][] = [["rice", "stock.food"], ["jeera", "stock.spices"]];

/** Empty figures are dashes, so the ones that matter stand out. */
const kilograms = (quantity: number) => (quantity ? quantity.toLocaleString("en-IN", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : "–");

function lineOf(item: FoodItem, figures: Figures, preview: StockPreview): Record<(typeof COLUMNS)[number], number> {
  const typed = (kind: StockEntryKind) => (preview.kind === kind ? preview.quantityOf(item) : 0);
  const total = (kind: StockEntryKind) => roundNoise((figures.entries as StockRecord[]).filter((entry) => entry.kind === kind && entry.id !== preview.savedId).reduce((sum, entry) => sum + (entry.quantities[item] ?? 0), typed(kind)));
  const opening = preview.kind === "opening" ? typed("opening") : figures.opening[item];
  const line = { opening, received: total("received"), purchased: total("purchased"), spoiled: total("spoiled"), used: figures.used[item] };
  return { ...line, closing: roundNoise(opening + line.received + line.purchased - line.spoiled - line.used) };
}

/** `update` works the figures out again with what is typed. */
export function stockRegister({ t }: SchoolPage, figures: Figures, isStarted: boolean): { elements: HTMLElement[]; update(preview: StockPreview): void } {
  const cells = new Map(FOOD_ITEMS.map((item) => [item, COLUMNS.map((column) => el(column === "closing" ? "b" : "span"))]));
  const sheet = table(
    [{ label: t("stock.item") }, ...COLUMNS.map((column) => ({ label: t(`stock.${column}`), isNumber: true }))],
    FOOD_ITEMS.map((item) => ({ cells: [t(`food.${item}`), ...cells.get(item)!] })),
  );
  sheet.classList.add("stock-register");
  const rows = [...sheet.querySelectorAll("tbody tr")];
  for (const [first, title] of SECTIONS) {
    const heading = el("th", undefined, t(title));
    heading.colSpan = COLUMNS.length + 1;
    heading.scope = "colgroup";
    rows[FOOD_ITEMS.indexOf(first)]!.before(nest(el("tr", "stock-group"), heading));
  }
  const shortage = el("p", "warn-line");
  shortage.setAttribute("role", "status");
  return {
    elements: [shortage, sheet],
    update(preview) {
      const short: string[] = [];
      for (const [item, line] of cells) {
        const values = lineOf(item, figures, preview);
        COLUMNS.forEach((column, i) => setFigure(line[i]!, kilograms(values[column])));
        const isShort = isStarted && values.closing < 0;
        line.at(-1)!.classList.toggle("note", isShort);
        if (isShort) short.push(`${t(`food.${item}`)} ${kilograms(-values.closing)}`);
      }
      // Only a warning: the register has to be able to say what happened.
      shortage.hidden = !short.length;
      shortage.textContent = t("meals.shortage", { items: short.join(", ") });
    },
  };
}
