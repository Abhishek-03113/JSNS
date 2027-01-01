/** Writes reports as an XLSX workbook, one worksheet each. */
import { crc32, deflateRawSync } from "node:zlib";
import type { CellValue, Report, ReportSection } from "./report.ts";

const encoder = new TextEncoder();
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.";

interface Look {
  bold?: boolean;
  size?: number;
  center?: boolean;
  boxed?: boolean;
  shaded?: boolean;
}
/** Cell looks, in the order they are listed in the stylesheet after the default one. */
const LOOKS = {
  title: { bold: true, size: 16, center: true },
  detail: { center: true },
  heading: { bold: true },
  head: { bold: true, center: true, boxed: true, shaded: true },
  cell: { boxed: true },
  total: { bold: true, boxed: true },
  text: {},
} satisfies Record<string, Look>;
type LookName = keyof typeof LOOKS;
const LOOK_NAMES = Object.keys(LOOKS) as LookName[];
const MAX_DECIMALS = 5;

interface Cell {
  value: CellValue;
  look: LookName;
  decimals?: number;
}
type Row = { cells: Cell[]; isMerged?: boolean };

export function renderReportsXlsx(reports: Report[]): Uint8Array {
  const names = sheetNames(reports);
  const sheetTags = names.map((name, i) => `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`);
  const relationships = reports.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${RELATIONS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`);
  const overrides = reports.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CONTENT_TYPE}worksheet+xml"/>`);
  return zip([
    [
      "[Content_Types].xml",
      `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CONTENT_TYPE}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${CONTENT_TYPE}styles+xml"/>${overrides.join("")}</Types>`,
    ],
    ["_rels/.rels", `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<workbook xmlns="${MAIN}" xmlns:r="${RELATIONS}"><sheets>${sheetTags.join("")}</sheets></workbook>`],
    [
      "xl/_rels/workbook.xml.rels",
      `<Relationships xmlns="${PACKAGE}/relationships">${relationships.join("")}<Relationship Id="rId${reports.length + 1}" Type="${RELATIONS}/styles" Target="styles.xml"/></Relationships>`,
    ],
    ["xl/styles.xml", stylesXml()],
    ...reports.map((report, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, worksheetXml(report)]),
  ]);
}

/** Excel allows 31 characters, no []:*?/\ and no repeats. */
function sheetNames(reports: Report[]): string[] {
  const used = new Set<string>();
  return reports.map((report) => {
    const base = report.title.replace(/[[\]:*?/\\']/g, "-").trim() || "Report";
    let name = base.slice(0, 31);
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 27)} (${n})`;
    used.add(name.toLowerCase());
    return name;
  });
}

// Each look exists once per number format: no fixed decimals, then 0 to MAX_DECIMALS.
const styleIndex = (look: LookName, decimals?: number) => 1 + LOOK_NAMES.indexOf(look) * (MAX_DECIMALS + 2) + (decimals === undefined ? 0 : decimals + 1);
const FIRST_CUSTOM_FORMAT = 164;

function stylesXml(): string {
  const formats = Array.from({ length: MAX_DECIMALS + 1 }, (_, d) => `<numFmt numFmtId="${FIRST_CUSTOM_FORMAT + d}" formatCode="0${d ? "." + "0".repeat(d) : ""}"/>`);
  const fonts = LOOK_NAMES.map((name) => {
    const look: Look = LOOKS[name];
    return `<font>${look.bold ? "<b/>" : ""}<sz val="${look.size ?? 11}"/><name val="Mangal"/></font>`;
  });
  const styles = LOOK_NAMES.flatMap((name, i) => {
    const look: Look = LOOKS[name];
    const xf = (format: number) =>
      `<xf numFmtId="${format}" fontId="${i + 1}" fillId="${look.shaded ? 2 : 0}" borderId="${look.boxed ? 1 : 0}" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${look.center ? 'horizontal="center" ' : ""}vertical="center" wrapText="1"/></xf>`;
    return [xf(0), ...formats.map((_, d) => xf(FIRST_CUSTOM_FORMAT + d))];
  });
  const thin = ["left", "right", "top", "bottom"].map((side) => `<${side} style="thin"/>`).join("");
  return `<styleSheet xmlns="${MAIN}"><numFmts count="${formats.length}">${formats.join("")}</numFmts><fonts count="${fonts.length + 1}"><font><sz val="11"/><name val="Mangal"/></font>${fonts.join("")}</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDEDEA"/></patternFill></fill></fills><borders count="2"><border/><border>${thin}</border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${styles.length + 1}"><xf/>${styles.join("")}</cellXfs></styleSheet>`;
}

function worksheetXml(report: Report): string {
  const line = (value: string, look: LookName): Row => ({ cells: [{ value, look }], isMerged: true });
  const gap: Row = { cells: [] };
  const rows: Row[] = [
    line(report.title, "title"),
    ...report.details.map((detail) => line(detail, "detail")),
    ...report.sections.flatMap((section) => [gap, ...("heading" in section && section.heading ? [line(section.heading, "heading")] : []), ...sectionRows(section)]),
  ];
  if (report.signatures.length) rows.push(gap, gap, { cells: report.signatures.map((value) => ({ value, look: "heading" })) });

  const columnCount = Math.max(2, ...rows.map((row) => row.cells.length));
  const widths = Array.from({ length: columnCount }, (_, c) => Math.max(10, ...report.sections.map((s) => (s.kind === "table" ? (s.columns[c]?.width ?? 0) : s.kind === "facts" ? [36, 18][c] ?? 0 : 0))));
  const merges = rows.flatMap((row, r) => (row.isMerged ? [`<mergeCell ref="A${r + 1}:${columnLetters(columnCount)}${r + 1}"/>`] : []));
  const rowXml = rows.map((row, r) => `<row r="${r + 1}">${row.cells.map((cell, c) => cellXml(columnLetters(c + 1) + (r + 1), cell)).join("")}</row>`);
  const columnXml = widths.map((width, c) => `<col min="${c + 1}" max="${c + 1}" width="${width}" customWidth="1"/>`);
  return `<worksheet xmlns="${MAIN}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><cols>${columnXml.join("")}</cols><sheetData>${rowXml.join("")}</sheetData><mergeCells count="${merges.length}">${merges.join("")}</mergeCells><pageSetup paperSize="9" orientation="${report.landscape ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

function sectionRows(section: ReportSection): Row[] {
  switch (section.kind) {
    case "table":
      return [
        { cells: section.columns.map((column) => ({ value: column.label, look: "head" })) },
        ...section.rows.map((row): Row => ({ cells: row.cells.map((value, c) => ({ value, look: row.isTotal ? "total" : "cell", decimals: section.columns[c]?.decimals })) })),
      ];
    case "facts":
      return section.facts.map(({ label, value }): Row => ({ cells: [{ value: label, look: "cell" }, { value, look: "total" }] }));
    case "text":
      return [{ cells: [{ value: section.text, look: "text" }], isMerged: true }];
  }
}

function cellXml(ref: string, { value, look, decimals }: Cell): string {
  const open = `<c r="${ref}" s="${styleIndex(look, typeof value === "number" ? decimals : undefined)}"`;
  if (value === null) return open + "/>";
  return typeof value === "number" ? `${open}><v>${value}</v></c>` : `${open} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

function columnLetters(column: number): string {
  let letters = "";
  for (let n = column; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return letters;
}

// XML 1.0 has no way to write most control characters, not even escaped.
const escapeXml = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** An XLSX file is a zip of XML parts. */
function zip(parts: [name: string, xml: string][]): Uint8Array {
  const bodies: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, xml] of parts) {
    const fileName = Buffer.from(name);
    const body = encoder.encode(XML_HEAD + xml);
    const packed = deflateRawSync(body);
    // Fields the local and central headers share: version, flags, deflate, a fixed date, checksum and sizes.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(8, 4);
    shared.writeUInt16LE(0x21, 8);
    shared.writeUInt32LE(crc32(body), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(body.length, 18);
    shared.writeUInt16LE(fileName.length, 22);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(offset, 10);
    bodies.push(Buffer.from([0x50, 0x4b, 3, 4]), shared, fileName, packed);
    directory.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), shared, rest, fileName);
    offset += 30 + fileName.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(directory.reduce((size, part) => size + part.length, 0), 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...bodies, ...directory, end]));
}
