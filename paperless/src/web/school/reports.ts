/* Everything there is to print, grouped by the period it covers. */
import { attendancePercent, SCOPES, type DaySummary, type Scope } from "../../school/attendance.ts";
import { formatCell, type Report, type ReportSection } from "../../documents/report.ts";
import { academicYearOf, addDays, firstDateOf, formatDate, lastDateOf, monthOf, today } from "../../school/calendar.ts";
import type { MessageKey } from "../../school/i18n.ts";
import type { ReportListing, ReportPeriod } from "../../school/reports/definition.ts";
import type { AttendanceView } from "../../school/service.ts";
import { el } from "../lib/ui.ts";
import { button, chip, dateInput, disclosure, errorText, labelled, pageHead, panel, run, selectInput, table, type SchoolPage, type Section } from "./page.ts";
import { trendChart } from "./trendChart.ts";

const YEARS_BACK = 5;
const TREND_DAYS = 30;

/** Kept while looking at several reports for the same period. */
const periods: Record<ReportPeriod, string> = { date: today(), month: monthOf(today()), year: academicYearOf(today()), now: "" };

interface Group {
  label: MessageKey;
  covers: ReportPeriod[];
  picker(page: SchoolPage): HTMLElement;
  /** Whether everything the reports need has been entered. */
  status(page: SchoolPage): Promise<HTMLElement>;
}
const pick = (page: SchoolPage, period: ReportPeriod) => (value: string) => {
  periods[period] = value;
  page.redraw();
};
const GROUPS: Group[] = [
  { label: "report.forMonth", covers: ["month"], picker: (page) => dateInput(periods.month, pick(page, "month"), "month"), status: (page) => attendanceStatus(page, firstDateOf(periods.month), lastDateOf(periods.month)) },
  { label: "report.forDay", covers: ["date"], picker: (page) => dateInput(periods.date, pick(page, "date")), status: (page) => attendanceStatus(page, periods.date, periods.date) },
  {
    label: "report.forYear",
    covers: ["year", "now"],
    picker(page) {
      const thisYear = Number(academicYearOf(today()).slice(0, 4));
      const years = Array.from({ length: YEARS_BACK }, (_, i) => academicYearOf(`${thisYear - i}-04-01`));
      return selectInput(years.map((year) => ({ value: year, label: year })), periods.year, pick(page, "year"));
    },
    status: async ({ t, school }) => (school.profile.udise ? chip(t("state.upToDate"), "done") : chip(t("report.udiseMissing"), "warn")),
  },
];

async function attendanceStatus({ t, get }: SchoolPage, from: string, to: string): Promise<HTMLElement> {
  const { days } = await get<AttendanceView>(`/attendance?from=${from}&to=${to}`);
  const missing = days.filter((day) => day.isDue).reduce((sum, { totals }) => sum + totals.school.expectedClasses - totals.school.markedClasses, 0);
  if (missing) return chip(t("state.classesMissing", { count: missing }), "warn");
  return days.some((day) => day.totals.school.markedClasses) ? chip(t("state.upToDate"), "done") : chip(t(days.every((day) => day.isHoliday) ? "state.holiday" : "state.notMarked"));
}

export const reports: Section = async (page, host) => {
  const { t } = page;
  const { reports: listings } = await page.get<{ reports: ReportListing[] }>("/reports");
  const preview = el("div", "workspace");
  const list = el("div", "workspace");
  list.dataset.tour = "reports";
  for (const group of GROUPS) {
    const box = panel();
    const head = el("div", "field-head");
    const title = el("div", "row");
    const picker = group.picker(page);
    picker.classList.add("ready");
    picker.style.width = "auto";
    picker.setAttribute("aria-label", t(group.label));
    title.append(el("h2", undefined, t(group.label)), picker);
    const status = el("span");
    head.append(title, status);
    group.status(page).then(
      (found) => status.replaceChildren(found),
      () => {},
    );
    const rows = el("div", "rows");
    // The meal registers are filed every month, so they come first.
    const offered = listings.filter((listing) => group.covers.includes(listing.period)).toSorted((a, b) => Number(b.category === "meals") - Number(a.category === "meals"));
    for (const { name, title: label, period } of offered) {
      const path = (format: string) => `/reports/${name}?${new URLSearchParams({ period: periods[period], language: page.language, format })}`;
      const row = el("div", "item-row report-row");
      const view = button(
        t("action.view"),
        (self) =>
          run(self, async () => {
            const { reports: built } = await page.get<{ reports: Report[] }>(path("json"));
            preview.replaceChildren(...built.map((report) => reportPreview(report)));
            preview.scrollIntoView({ block: "start" });
          }),
        "link",
      );
      row.append(el("span", "grow", t(label)), view, fileLink(t("action.pdf"), page.url(path("pdf")), true), fileLink(t("action.excel"), page.url(path("xlsx")), false));
      for (const control of row.querySelectorAll(".link")) control.setAttribute("aria-label", `${t(label)}, ${control.textContent}`);
      rows.append(row);
    }
    box.append(head, rows);
    list.append(box);
  }
  host.append(pageHead(t("nav.reports")), list, preview, trend(page));
};

/** Attendance by day as a line, loaded when it is opened. */
function trend(page: SchoolPage): HTMLElement {
  const { t } = page;
  const range = { from: addDays(today(), -TREND_DAYS), to: today() };
  let scope: Scope = "school";
  let days: DaySummary[] = [];
  const chart = el("div");
  const draw = () =>
    chart.replaceChildren(
      trendChart(
        days.filter((day) => !day.isHoliday).map((day) => ({ label: formatDate(day.date), percent: attendancePercent(day.totals[scope]) })),
        `${t("attendance.trend")}, ${t(`attendance.${scope}`)}`,
        t("state.notMarked"),
      ),
    );
  const load = async () => {
    if (range.to < range.from) return;
    try {
      ({ days } = await page.get<AttendanceView>(`/attendance?from=${range.from}&to=${range.to}`));
      draw();
    } catch (error) {
      chart.replaceChildren(el("p", "status error", errorText(error, t)));
    }
  };
  const filters = el("div", "filters");
  const controls = {
    from: dateInput(range.from, (value) => ((range.from = value), void load())),
    to: dateInput(range.to, (value) => ((range.to = value), void load())),
    scope: selectInput(SCOPES.map((value) => ({ value, label: t(`attendance.${value}`) })), scope, (value) => ((scope = value as Scope), draw())),
  };
  for (const control of Object.values(controls)) control.classList.add("ready");
  filters.append(labelled(t("attendance.from"), controls.from), labelled(t("attendance.to"), controls.to), labelled(t("attendance.group"), controls.scope));
  const box = disclosure(t("attendance.trend"), filters, chart);
  box.addEventListener("toggle", () => box.open && !days.length && void load());
  return box;
}

function fileLink(label: string, href: string, isNewTab: boolean): HTMLAnchorElement {
  const link = el("a", "link", label);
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
