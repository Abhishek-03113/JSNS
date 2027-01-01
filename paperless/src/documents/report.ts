/** A report as data. Renderers turn it into PDF or XLSX, and pages show it as HTML; none of them know what it is about. */

export type CellValue = string | number | null;

export interface ReportColumn {
  label: string;
  /** Relative width, in characters. */
  width: number;
  align?: "left" | "right" | "center";
  /** Fixed decimals for the numbers in this column. */
  decimals?: number;
}
export interface ReportRow {
  cells: CellValue[];
  isTotal?: boolean;
}
export type ReportSection =
  | { kind: "table"; heading?: string; columns: ReportColumn[]; rows: ReportRow[] }
  /** Labelled values, such as enrolment and working days. */
  | { kind: "facts"; heading?: string; facts: { label: string; value: CellValue }[] }
  | { kind: "text"; text: string };
export interface Report {
  title: string;
  /** Lines under the title: school, place, period. */
  details: string[];
  landscape: boolean;
  sections: ReportSection[];
  /** Places to sign at the foot of the report. */
  signatures: string[];
}

export function formatCell(value: CellValue, column: Pick<ReportColumn, "decimals"> = {}): string {
  if (value === null) return "";
  if (typeof value === "string") return value;
  return column.decimals === undefined ? String(value) : value.toFixed(column.decimals);
}
