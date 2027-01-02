/* Everything there is to print, grouped by the period it covers. */
import { formatCell, type Report, type ReportSection } from "../../documents/report.ts";
import { attendancePercent, SCOPES, type DaySummary, type Scope } from "../../school/attendance.ts";
import { academicYearOf, addDays, firstDateOf, formatDate, lastDateOf, today } from "../../school/calendar.ts";
import type { MessageKey } from "../../school/i18n.ts";
import type { ReportListing, ReportPeriod } from "../../school/reports/definition.ts";
import type { AttendanceView } from "../../school/service.ts";
import { button, linkTo } from "../ui/button.ts";
import { openDialog } from "../ui/dialog.ts";
import { box, el, nest, type Content } from "../ui/dom.ts";
import { datePicker } from "../ui/datePicker.ts";
import { labelled, selectInput } from "../ui/field.ts";
import { chip, disclosure, headRow, hiddenTitle, hint, panel, sectionTitle } from "../ui/layout.ts";
import { loadInto, skeletonLines } from "../ui/loading.ts";
import { table } from "../ui/table.ts";
import { trendChart } from "../ui/trendChart.ts";
import type { Section, SchoolPage } from "./page.ts";
import { endTip, tipFor } from "./tip.ts";

const YEARS_BACK = 5;
const TREND_DAYS = 30;

interface Group {
  label: MessageKey;
  covers: ReportPeriod[];
  picker(page: SchoolPage, describe: string): HTMLElement;
  /** Whether everything the reports need has been entered. */
  status(page: SchoolPage): Promise<HTMLElement>;
}
const pick = ({ look }: SchoolPage, period: ReportPeriod) => (value: string) => look({ periods: { [period]: value } });
const GROUPS: Group[] = [
  {
    label: "report.forMonth",
    covers: ["month"],
    picker: (page, describe) => datePicker(page.shown.periods.month, pick(page, "month"), { unit: "month", describe, key: "report month", hasSteps: true }),
    status: (page) => attendanceStatus(page, firstDateOf(page.shown.periods.month), lastDateOf(page.shown.periods.month)),
  },
  {
    label: "report.forDay",
    covers: ["date"],
    picker: (page, describe) => datePicker(page.shown.periods.date, pick(page, "date"), { describe, key: "report day", hasSteps: true }),
    status: (page) => attendanceStatus(page, page.shown.periods.date, page.shown.periods.date),
  },
  {
    label: "report.forYear",
    covers: ["year", "now"],
    picker(page, describe) {
      const thisYear = Number(academicYearOf(today()).slice(0, 4));
      const years = Array.from({ length: YEARS_BACK }, (_, i) => academicYearOf(`${thisYear - YEARS_BACK + 1 + i}-04-01`));
      return datePicker(page.shown.periods.year, pick(page, "year"), { unit: "year", years, describe, key: "report year", hasSteps: true });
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
  const groups = GROUPS.map((group) => {
    const status = el("span");
    group.status(page).then(
      (found) => status.replaceChildren(found),
      () => {},
    );
    // The meal registers are filed every month, so they come first.
    const offered = listings.filter((listing) => group.covers.includes(listing.period)).toSorted((a, b) => Number(b.category === "meals") - Number(a.category === "meals"));
    const title = el("h2", undefined, t(group.label));
    return panel(undefined, headRow(nest(box("row report-period"), title, group.picker(page, t(group.label))), status), box("rows", ...offered.map((listing) => reportRow(page, listing))));
  });
  nest(host, hiddenTitle(t("nav.reports")), tipFor(page, "reports"), ...groups, trend(page));
};

function reportRow(page: SchoolPage, { name, title, period }: ReportListing): HTMLElement {
  const { t, language, shown } = page;
  const label = t(title);
  const path = (format: string) => `/reports/${name}?${new URLSearchParams({ period: shown.periods[period], language, format })}`;
  const describe = (action: string) => `${label}, ${action}`;
  const files = (variant: "link" | "primary" | "secondary"): Content[] => [
    linkTo(t(variant === "link" ? "action.pdf" : "action.print"), page.url(path("pdf")), { variant: variant === "link" ? "link" : "primary", isNewTab: true, describe: describe(t("action.print")) }),
    linkTo(t("action.excel"), page.url(path("xlsx")), { variant: variant === "link" ? "link" : "secondary", describe: describe(t("action.excel")) }),
  ];
  const view = () => {
    endTip(page.school.id, "reports");
    const body = box("report-view");
    openDialog({ title: label, isWide: true, content: [body], actions: () => files("primary") });
    void loadInto(body, skeletonLines(8), async () => (await page.get<{ reports: Report[] }>(path("json"))).reports.map(reportPreview));
  };
  const line = box("item-row report-row", el("span", "grow", label), button(t("action.view"), view, { variant: "link", describe: describe(t("action.view")) }), ...files("link"));
  line.dataset.report = name;
  return line;
}

/** Attendance by day as a line, loaded when it is opened. */
function trend(page: SchoolPage): HTMLElement {
  const { t } = page;
  const range = { from: addDays(today(), -TREND_DAYS), to: today() };
  let scope: Scope = "school";
  let loaded: { path: string; days: DaySummary[] } | null = null;
  const chart = box("");
  const draw = async (signal: AbortSignal): Promise<Node[]> => {
    const path = `/attendance?from=${range.from}&to=${range.to}`;
    if (loaded?.path !== path) loaded = { path, days: (await page.get<AttendanceView>(path, signal)).days };
    const points = loaded.days.filter((day) => !day.isHoliday).map((day) => ({ label: formatDate(day.date), percent: attendancePercent(day.totals[scope]) }));
    return [trendChart(points, `${t("attendance.trend")}, ${t(`attendance.${scope}`)}`, t("state.notMarked"))];
  };
  const load = () => void loadInto(chart, skeletonLines(3), draw);
  const setRange = (end: "from" | "to") => (value: string) => {
    range[end] = value;
    if (range.to >= range.from) load();
  };
  const setScope = (value: string) => {
    scope = value as Scope;
    load();
  };
  const filters = box(
    "filters",
    labelled(t("attendance.from"), datePicker(range.from, setRange("from"), { max: today(), describe: t("attendance.from") })),
    labelled(t("attendance.to"), datePicker(range.to, setRange("to"), { max: today(), describe: t("attendance.to") })),
    labelled(t("attendance.group"), selectInput(SCOPES.map((value) => ({ value, label: t(`attendance.${value}`) })), scope, setScope, { isReady: true })),
  );
  const part = disclosure(t("attendance.trend"), filters, chart);
  part.addEventListener("toggle", () => part.open && !loaded && load());
  return part;
}

function reportPreview(report: Report): HTMLElement {
  const sections = report.sections.flatMap((section) => [section.kind !== "text" && section.heading ? sectionTitle(section.heading) : null, sectionPreview(section)]);
  return box("report-page", el("h3", "section-title", report.title), ...report.details.map(hint), ...sections);
}
function sectionPreview(section: ReportSection): HTMLElement {
  switch (section.kind) {
    case "table":
      return table(
        section.columns.map((column) => ({ label: column.label, isNumber: column.align === "right" })),
        section.rows.map((line) => ({ cells: line.cells.map((value, c) => formatCell(value, section.columns[c])), isTotal: line.isTotal })),
      );
    case "facts":
      return table([{ label: "" }, { label: "" }], section.facts.map(({ label, value }) => ({ cells: [label, formatCell(value)] })));
    case "text":
      return hint(section.text);
  }
}
