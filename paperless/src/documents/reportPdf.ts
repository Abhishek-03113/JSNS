/** Draws reports as an A4 PDF, each starting on a new page, with the given fonts embedded. */
import PDFDocument from "pdfkit";
import { formatCell, type Report, type ReportColumn, type ReportRow, type ReportSection } from "./report.ts";

export interface PdfFonts {
  regular: Uint8Array;
  bold: Uint8Array;
}
type Weight = keyof PdfFonts;
type Align = NonNullable<ReportColumn["align"]>;

const MARGIN = 28;
const FOOTER = 16;
const LINE_HEIGHT = 1.45;
const CELL_PADDING = 3;
const INK = "#141512";
const RULE = "#8a8b84";
const SHADE = "#ededea";

export function renderReportsPdf(reports: Report[], fonts: PdfFonts): Promise<Uint8Array> {
  // Giving the document a font up front keeps pdfkit from reading its built-in ones off the disk.
  const regular = Buffer.from(fonts.regular);
  const doc = new PDFDocument({ autoFirstPage: false, bufferPages: true, font: regular as unknown as string, info: { Title: reports[0]?.title ?? "" } });
  doc.registerFont("regular", regular);
  doc.registerFont("bold", Buffer.from(fonts.bold));
  const chunks: Buffer[] = [];
  const done = new Promise<Uint8Array>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on("error", reject);
  });
  for (const report of reports) new ReportPages(doc, report).draw();
  numberPages(doc);
  doc.end();
  return done;
}

function numberPages(doc: PDFKit.PDFDocument) {
  const { start, count } = doc.bufferedPageRange();
  if (count < 2) return;
  for (let page = start; page < start + count; page++) {
    doc.switchToPage(page);
    drawLines(doc, [`${page + 1} / ${count}`], { x: MARGIN, y: doc.page.height - MARGIN, width: doc.page.width - 2 * MARGIN, size: 8, weight: "regular", align: "right" });
  }
}

class ReportPages {
  private y = MARGIN;

  constructor(
    private readonly doc: PDFKit.PDFDocument,
    private readonly report: Report,
  ) {}

  private get width() {
    return this.doc.page.width - 2 * MARGIN;
  }
  private get bottom() {
    return this.doc.page.height - MARGIN - FOOTER;
  }

  draw() {
    this.newPage();
    this.paragraph(this.report.title, { size: 15, weight: "bold", align: "center" });
    for (const detail of this.report.details) this.paragraph(detail, { size: 10, weight: "regular", align: "center" });
    for (const section of this.report.sections) {
      this.y += 8;
      if (section.kind !== "text" && section.heading) this.paragraph(section.heading, { size: 11, weight: "bold", align: "left" });
      this.section(section);
    }
    if (this.report.signatures.length) this.signatures();
  }

  private newPage() {
    this.doc.addPage({ size: "A4", layout: this.report.landscape ? "landscape" : "portrait", margin: 0 });
    this.y = MARGIN;
  }

  private reserve(height: number) {
    if (this.y + height > this.bottom && this.y > MARGIN) this.newPage();
  }

  private section(section: ReportSection) {
    switch (section.kind) {
      case "table":
        return this.table(section.columns, section.rows);
      case "facts":
        return this.facts(section.facts.map(({ label, value }) => [label, formatCell(value)]));
      case "text":
        return this.paragraph(section.text, { size: 9, weight: "regular", align: "left" });
    }
  }

  private paragraph(text: string, style: { size: number; weight: Weight; align: Align }) {
    const lines = wrap(this.doc, text, this.width, style);
    const height = lines.length * style.size * LINE_HEIGHT;
    this.reserve(height);
    drawLines(this.doc, lines, { x: MARGIN, y: this.y, width: this.width, ...style });
    this.y += height + 2;
  }

  /** Two label-and-value pairs to a line. */
  private facts(facts: [label: string, value: string][]) {
    const half = this.width / 2;
    const rows = Array.from({ length: Math.ceil(facts.length / 2) }, (_, i) => facts.slice(i * 2, i * 2 + 2).flat());
    const widths = [half * 0.55, half * 0.45, half * 0.55, half * 0.45];
    for (const cells of rows) this.tableRow(cells, widths, { size: 9, aligns: ["left"], weights: ["regular", "bold", "regular", "bold"] });
  }

  private table(columns: ReportColumn[], rows: ReportRow[]) {
    const totalWidth = columns.reduce((sum, column) => sum + column.width, 0);
    const widths = columns.map((column) => (column.width / totalWidth) * this.width);
    // Wide registers get smaller type so a day stays on one line.
    const size = columns.length > 14 ? 6.5 : columns.length > 9 ? 8 : 9;
    const aligns = columns.map((column) => column.align ?? "left");
    const head = () => this.tableRow(columns.map((column) => column.label), widths, { size, aligns: ["center"], weights: ["bold"], isShaded: true });
    this.reserve(size * LINE_HEIGHT * 5);
    head();
    for (const row of rows) {
      const cells = row.cells.map((value, c) => formatCell(value, columns[c]));
      this.tableRow(cells, widths, { size, aligns, weights: [row.isTotal ? "bold" : "regular"], onNewPage: head });
    }
  }

  /** Styles repeat from the start when there are fewer of them than cells. */
  private tableRow(cells: string[], widths: number[], style: { size: number; aligns: Align[]; weights: Weight[]; isShaded?: boolean; onNewPage?: () => void }) {
    const { doc } = this;
    const weightOf = (c: number) => style.weights[c % style.weights.length]!;
    const wrapped = cells.map((cell, c) => wrap(doc, cell, widths[c]! - 2 * CELL_PADDING, { size: style.size, weight: weightOf(c) }));
    const height = Math.max(1, ...wrapped.map((lines) => lines.length)) * style.size * LINE_HEIGHT + 2 * CELL_PADDING;
    if (this.y + height > this.bottom) {
      this.newPage();
      style.onNewPage?.();
    }
    let x = MARGIN;
    wrapped.forEach((lines, c) => {
      const width = widths[c]!;
      doc.lineWidth(0.5).rect(x, this.y, width, height);
      if (style.isShaded) doc.fillAndStroke(SHADE, RULE);
      else doc.stroke(RULE);
      const textHeight = lines.length * style.size * LINE_HEIGHT;
      drawLines(doc, lines, { x: x + CELL_PADDING, y: this.y + (height - textHeight) / 2, width: width - 2 * CELL_PADDING, size: style.size, weight: weightOf(c), align: style.aligns[c % style.aligns.length]! });
      x += width;
    });
    this.y += height;
  }

  private signatures() {
    this.reserve(60);
    const width = this.width / this.report.signatures.length;
    this.report.signatures.forEach((label, i) => {
      const align = i === this.report.signatures.length - 1 ? "right" : "left";
      drawLines(this.doc, label.split("\n"), { x: MARGIN + i * width, y: this.y + 32, width, size: 10, weight: "bold", align });
    });
    this.y += 60;
  }
}

// Text. Letter shaping works on one script at a time, so mixed lines are split into Devanagari and the rest.

const SCRIPT_RUNS = /[\u0900-\u097f\u200c\u200d]+|[^\u0900-\u097f\u200c\u200d]+/g;

const fontInUse = new WeakMap<PDFKit.PDFDocument, Weight>();
/** pdfkit opens the document's first font again each time it is chosen by name, so it is only chosen when it changes. */
function useFont(doc: PDFKit.PDFDocument, weight: Weight) {
  if (fontInUse.get(doc) === weight) return;
  doc.font(weight);
  fontInUse.set(doc, weight);
}

function measure(doc: PDFKit.PDFDocument, text: string, { size, weight }: { size: number; weight: Weight }): number {
  useFont(doc, weight);
  doc.fontSize(size);
  return (text.match(SCRIPT_RUNS) ?? []).reduce((width, run) => width + doc.widthOfString(run), 0);
}

function wrap(doc: PDFKit.PDFDocument, text: string, width: number, style: { size: number; weight: Weight }): string[] {
  return text.split("\n").flatMap((paragraph) => {
    const lines: string[] = [];
    let line = "";
    for (const word of paragraph.split(/(?<=[ ,/-])/).flatMap((part) => breakWord(doc, part, width, style))) {
      if (line && measure(doc, (line + word).trimEnd(), style) > width) {
        lines.push(line.trimEnd());
        line = "";
      }
      line += word;
    }
    return [...lines, line.trimEnd()];
  });
}

const graphemes = new Intl.Segmenter("mr", { granularity: "grapheme" });
/** Splits a word that can't fit on a line by itself, between whole letters. */
function breakWord(doc: PDFKit.PDFDocument, word: string, width: number, style: { size: number; weight: Weight }): string[] {
  if (measure(doc, word.trimEnd(), style) <= width) return [word];
  const pieces = [""];
  for (const { segment } of graphemes.segment(word)) {
    const last = pieces.length - 1;
    if (pieces[last] && measure(doc, pieces[last] + segment, style) > width) pieces.push(segment);
    else pieces[last] += segment;
  }
  return pieces;
}

function drawLines(doc: PDFKit.PDFDocument, lines: string[], box: { x: number; y: number; width: number; size: number; weight: Weight; align: Align }) {
  lines.forEach((line, i) => {
    const space = box.width - measure(doc, line, box);
    let x = box.x + (box.align === "right" ? space : box.align === "center" ? space / 2 : 0);
    doc.fillColor(INK);
    for (const run of line.match(SCRIPT_RUNS) ?? []) {
      doc.text(run, x, box.y + i * box.size * LINE_HEIGHT, { lineBreak: false });
      x += doc.widthOfString(run);
    }
  });
}
