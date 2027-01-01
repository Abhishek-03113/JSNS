import { attendancePercent, CLASS_GROUP_KEYS, SCOPES, type DaySummary, type Scope } from "../../school/attendance.ts";
import { addDays, formatDate, today } from "../../school/calendar.ts";
import type { AttendanceView } from "../../school/service.ts";
import { el } from "../lib/ui.ts";
import { chip, classLabel, dateInput, labelled, pageHead, panel, selectInput, table, type SchoolPage, type Section } from "./page.ts";
import { trendChart } from "./trendChart.ts";

const TREND_DAYS = 30;

export const dashboard: Section = async (page, host) => {
  const { t } = page;
  const date = today();
  const mark = el("a", "btn btn-primary", t("action.mark"));
  mark.href = "/school/attendance";
  host.append(pageHead(page.school.name, mark));
  if (!page.classes.length) {
    const hint = panel();
    const link = el("a", undefined, t("nav.classes"));
    link.href = "/school/classes";
    hint.append(el("p", "hint", t("setup.needClasses")), link);
    host.append(hint);
    return;
  }
  const { records, days } = await page.get<AttendanceView>(`/attendance?from=${date}&to=${date}`);
  const day = days[0]!;

  const tiles = el("div", "stats");
  for (const scope of ["school", ...CLASS_GROUP_KEYS] as Scope[]) tiles.append(tile(page, day, scope));
  host.append(el("h2", "section-title", `${t("attendance.today")}, ${formatDate(date)}`), tiles);

  const byClass = new Map(records.map((record) => [record.classId, record]));
  const rows = page.classes
    .filter((schoolClass) => !schoolClass.closedOn)
    .map((schoolClass) => {
      const record = byClass.get(schoolClass.id);
      const status = record ? chip(t("state.marked")) : day.isHoliday ? chip(t("state.holiday")) : chip(t("state.notMarked"), true);
      return { cells: [classLabel(schoolClass), record?.enrolled ?? schoolClass.enrolled, record?.present ?? null, record?.absent ?? null, percentText(record), status] };
    });
  const columns = [{ label: t("class.class") }, ...(["class.enrolled", "attendance.present", "attendance.absent", "attendance.percent"] as const).map((key) => ({ label: t(key), isNumber: true })), { label: t("attendance.status") }];
  host.append(table(columns, rows), trendPanel(page));
};

const percentText = (totals?: { present: number; enrolled: number }) => (totals && attendancePercent(totals)?.toFixed(2)) ?? null;

function tile({ t }: SchoolPage, day: DaySummary, scope: Scope): HTMLElement {
  const totals = day.totals[scope];
  const box = el("div", "stat");
  box.append(el("span", "stat-label", t(`attendance.${scope}`)));
  if (!totals.markedClasses) box.append(el("b", undefined, "–"), chip(t(day.isHoliday ? "state.holiday" : "state.notMarked"), !day.isHoliday));
  else {
    box.append(el("b", "num", `${percentText(totals)}%`), el("span", "muted num", `${totals.present} / ${totals.enrolled}, ${t("attendance.absent")} ${totals.absent}`));
    if (totals.markedClasses < totals.expectedClasses) box.append(chip(`${t("state.incomplete")}: ${totals.markedClasses} / ${totals.expectedClasses}`, true));
  }
  return box;
}

function trendPanel(page: SchoolPage): HTMLElement {
  const { t } = page;
  const range = { from: addDays(today(), -TREND_DAYS), to: today() };
  let scope: Scope = "school";
  let days: DaySummary[] = [];
  const box = panel(t("attendance.trend"));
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
    ({ days } = await page.get<AttendanceView>(`/attendance?from=${range.from}&to=${range.to}`));
    draw();
  };
  const filters = el("div", "filters");
  filters.append(
    labelled(t("attendance.from"), dateInput(range.from, (value) => ((range.from = value), void load()))),
    labelled(t("attendance.to"), dateInput(range.to, (value) => ((range.to = value), void load()))),
    labelled(
      t("attendance.group"),
      selectInput(
        SCOPES.map((value) => ({ value, label: t(`attendance.${value}`) })),
        scope,
        (value) => ((scope = value as Scope), draw()),
      ),
    ),
  );
  box.append(filters, chart);
  void load();
  return box;
}
