import { formatCell, type Report, type ReportSection } from "../../documents/report.ts";
import { academicYearOf, monthOf, today } from "../../school/calendar.ts";
import type { MessageKey } from "../../school/i18n.ts";
import type { ReportListing, ReportPeriod } from "../../school/reports/definition.ts";
import { el } from "../lib/ui.ts";
import { button, dateInput, labelled, pageHead, panel, run, selectInput, table, type SchoolPage, type Section } from "./page.ts";

const CATEGORIES = { attendance: "report.attendanceGroup", meals: "report.mealsGroup", school: "report.schoolGroup" } as const satisfies Record<string, MessageKey>;
const YEARS_BACK = 5;

/** Kept while looking at several reports for the same period. */
const periods: Record<ReportPeriod, string> = { date: today(), month: monthOf(today()), year: academicYearOf(today()), now: "" };

export const reports: Section = async (page, host) => {
  const { t } = page;
  const { reports: listings } = await page.get<{ reports: ReportListing[] }>("/reports");
  const preview = el("div", "workspace");
  const pick = (period: ReportPeriod) => (value: string) => {
    periods[period] = value;
    page.redraw();
  };
  const filters = el("div", "filters");
  const thisYear = Number(periodYear());
  const years = Array.from({ length: YEARS_BACK }, (_, i) => academicYearOf(`${thisYear - i}-04-01`));
  filters.append(
    labelled(t("attendance.date"), dateInput(periods.date, pick("date"))),
    labelled(t("attendance.month"), dateInput(periods.month, pick("month"), "month")),
    labelled(t("school.academicYear"), selectInput(years.map((year) => ({ value: year, label: year })), periods.year, pick("year"))),
  );
  host.append(pageHead(t("nav.reports")), filters);
  for (const [category, label] of Object.entries(CATEGORIES)) {
    const box = panel(t(label));
    const rows = el("div", "rows");
    for (const { name, title, period } of listings.filter((listing) => listing.category === category)) {
      const path = (format: string) => `/reports/${name}?${new URLSearchParams({ period: periods[period], language: page.language, format })}`;
      const row = el("div", "item-row report-row");
      row.append(
        el("span", "grow", t(title)),
        button(t("action.view"), (self) =>
          run(self, async () => {
            const { reports: built } = await page.get<{ reports: Report[] }>(path("json"));
            preview.replaceChildren(...built.map((report) => reportPreview(report)));
            preview.scrollIntoView({ block: "start" });
          }),
        ),
        fileLink(t("action.pdf"), page.url(path("pdf")), true),
        fileLink(t("action.excel"), page.url(path("xlsx")), false),
      );
      rows.append(row);
    }
    box.append(rows);
    host.append(box);
  }
  host.append(preview);
};

const periodYear = () => academicYearOf(today()).slice(0, 4);

function fileLink(label: string, href: string, isNewTab: boolean): HTMLAnchorElement {
  const link = el("a", "btn btn-secondary", label);
  link.href = href;
  if (isNewTab) {
    link.target = "_blank";
    link.rel = "noopener";
  }
  return link;
}

function reportPreview(report: Report): HTMLElement {
  const box = panel(report.title);
  for (const detail of report.details) box.append(el("p", "hint", detail));
  for (const section of report.sections) {
    if (section.kind !== "text" && section.heading) box.append(el("h3", "section-title", section.heading));
    box.append(sectionPreview(section));
  }
  return box;
}

function sectionPreview(section: ReportSection): HTMLElement {
  switch (section.kind) {
    case "table":
      return table(
        section.columns.map((column) => ({ label: column.label, isNumber: column.align === "right" })),
        section.rows.map((row) => ({ cells: row.cells.map((value, c) => formatCell(value, section.columns[c])), isTotal: row.isTotal })),
      );
    case "facts":
      return table([{ label: "" }, { label: "" }], section.facts.map(({ label, value }) => ({ cells: [label, formatCell(value)] })));
    case "text":
      return el("p", "hint", section.text);
  }
}
