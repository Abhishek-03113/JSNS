import { box, el, nest } from "./dom.ts";

export type Cell = string | number | null | Node;
export interface Column {
  label: string;
  isNumber?: boolean;
  /** The user types in this column. */
  isFill?: boolean;
  /** Left out on phones. */
  isDetail?: boolean;
}
export interface Row {
  cells: Cell[];
  isTotal?: boolean;
}
const classOf = (column?: Column) => [column?.isNumber && "num", column?.isFill && "fill", column?.isDetail && "detail"].filter(Boolean).join(" ") || undefined;

/** Each cell also carries its column's name, for phones that show a row as a card. */
export function table(columns: Column[], rows: Row[]): HTMLElement {
  const head = el("tr");
  for (const column of columns) {
    const th = el("th", classOf(column), column.label);
    th.scope = "col";
    head.append(th);
  }
  const body = el("tbody");
  for (const { cells, isTotal } of rows) {
    const line = el("tr", isTotal ? "total" : undefined);
    cells.forEach((cell, i) => {
      const td = el("td", classOf(columns[i]));
      td.dataset.label = columns[i]?.label ?? "";
      td.append(cell instanceof Node ? cell : cell === null ? "–" : String(cell));
      line.append(td);
    });
    body.append(line);
  }
  return box("table-wrap", nest(el("table", "data-table"), nest(el("thead"), head), body));
}

/** Enter and the arrow keys move up and down a column of boxes, as in a spreadsheet. Past the last box comes `after`. */
export function moveByKeys(sheet: HTMLElement, after: () => HTMLElement | null) {
  sheet.addEventListener("keydown", (event) => {
    const step = { Enter: event.shiftKey ? -1 : 1, ArrowDown: 1, ArrowUp: -1 }[event.key];
    const cell = event.target instanceof HTMLInputElement ? event.target.closest("td") : null;
    if (!step || !cell) return;
    event.preventDefault();
    const column = [...sheet.querySelectorAll<HTMLInputElement>(`tbody td:nth-child(${cell.cellIndex + 1}) input`)];
    const next = column[column.indexOf(event.target as HTMLInputElement) + step] ?? (step > 0 ? after() : null);
    next?.focus();
  });
}
