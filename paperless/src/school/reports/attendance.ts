import type { ReportColumn, ReportRow, ReportSection } from "../../documents/report.ts";
import { attendancePercent, SCOPES, totalPeriod, type Scope } from "../attendance.ts";
import { firstDateOf, formatDate, lastDateOf, monthOf, monthsOfYear, weekdayOf } from "../calendar.ts";
import { monthLabel, weekdayLabel, type Translate } from "../i18n.ts";
import { loadAttendance } from "../service.ts";
import { headmasterSignature, monthDetail, schoolDetails, type ReportDefinition } from "./definition.ts";

interface Counts {
  enrolled: number;
  present: number;
  absent: number;
}
const countColumns = (t: Translate): ReportColumn[] => [
  { label: t("class.enrolled"), width: 11, align: "right" },
  { label: t("attendance.present"), width: 11, align: "right" },
  { label: t("attendance.absent"), width: 11, align: "right" },
  { label: t("attendance.percent"), width: 13, align: "right", decimals: 2 },
];
const countCells = (counts: Counts) => [counts.enrolled, counts.present, counts.absent, attendancePercent(counts)];
const missingNote = (t: Translate, count: number): ReportSection[] => (count ? [{ kind: "text", text: t("report.missing", { count }) }] : []);

export const dailyAttendance: ReportDefinition = {
  title: "report.dailyAttendance",
  category: "attendance",
  period: "date",
  async build(context, date) {
    const { t, language } = context;
    const { classes, records, days } = await loadAttendance(context.records, date, date);
    const day = days[0]!;
    const byClass = new Map(records.map((record) => [record.classId, record]));
    const teachers = new Map((await context.records.staff()).map((member) => [member.id, member.name]));
    const classRows = classes
      .filter((schoolClass) => byClass.has(schoolClass.id) || !schoolClass.closedOn || schoolClass.closedOn > date)
      .map((schoolClass): ReportRow => {
        const record = byClass.get(schoolClass.id);
        const counts = record ? countCells(record) : [schoolClass.enrolled, null, null, null];
        return {
          cells: [schoolClass.grade, schoolClass.section, teachers.get(schoolClass.teacherId ?? "") ?? "", ...counts, t(record ? "state.marked" : day.isHoliday ? "state.holiday" : "state.notMarked")],
        };
      });
    const scopeRows = SCOPES.map((scope): ReportRow => {
      const totals = day.totals[scope];
      const cells = totals.markedClasses ? countCells(totals) : [totals.strength, null, null, null];
      return { cells: [t(`attendance.${scope}`), `${totals.markedClasses} / ${totals.expectedClasses}`, ...cells], isTotal: scope === "school" };
    });
    const { expectedClasses, markedClasses } = day.totals.school;
    return [
      {
        title: t("report.dailyAttendance"),
        details: [...schoolDetails(context), `${t("attendance.date")} - ${formatDate(date)}, ${weekdayLabel(language, weekdayOf(date))}`],
        landscape: false,
        sections: [
          {
            kind: "table",
            columns: [
              { label: t("class.class"), width: 9, align: "center" },
              { label: t("class.section"), width: 9, align: "center" },
              { label: t("class.teacher"), width: 24 },
              ...countColumns(t),
              { label: t("attendance.status"), width: 14 },
            ],
            rows: classRows,
          },
          {
            kind: "table",
            heading: t("attendance.total"),
            columns: [{ label: t("attendance.group"), width: 24 }, { label: t("attendance.classesMarked"), width: 18, align: "center" }, ...countColumns(t)],
            rows: scopeRows,
          },
          ...(day.isHoliday ? [] : missingNote(t, expectedClasses - markedClasses)),
        ],
        signatures: [await headmasterSignature(context)],
      },
    ];
  },
};

export const monthlyAttendance: ReportDefinition = {
  title: "report.monthlyAttendance",
  category: "attendance",
  period: "month",
  async build(context, month) {
    const { t, language } = context;
    const { days } = await loadAttendance(context.records, firstDateOf(month), lastDateOf(month));
    const periods = SCOPES.map((scope) => totalPeriod(days, scope));
    return [
      {
        title: t("report.monthlyAttendance"),
        details: [...schoolDetails(context), monthDetail(context, month)],
        landscape: true,
        sections: [
          {
            kind: "table",
            columns: [
              { label: t("attendance.date"), width: 12 },
              { label: t("attendance.day"), width: 11 },
              ...SCOPES.flatMap((scope) => countColumns(t).map((column) => ({ ...column, label: `${t(`attendance.${scope}`)} ${column.label}` }))),
              { label: t("attendance.status"), width: 12 },
            ],
            rows: [
              ...days.map((day): ReportRow => {
                const { markedClasses, expectedClasses } = day.totals.school;
                const status = day.isHoliday ? t("state.holiday") : markedClasses === 0 ? (day.isDue ? t("state.notMarked") : "") : markedClasses < expectedClasses ? t("state.incomplete") : "";
                const counts = SCOPES.flatMap((scope) => (day.totals[scope].markedClasses ? countCells(day.totals[scope]) : [null, null, null, null]));
                return { cells: [formatDate(day.date), weekdayLabel(language, weekdayOf(day.date)), ...counts, status] };
              }),
              { cells: [t("attendance.total"), "", ...periods.flatMap(countCells), ""], isTotal: true },
            ],
          },
          { kind: "facts", facts: [{ label: t("attendance.markedDays"), value: periods.at(-1)!.markedDays }, { label: t("attendance.missingEntries"), value: periods.at(-1)!.missingEntries }] },
          ...missingNote(t, periods.at(-1)!.missingEntries),
        ],
        signatures: [await headmasterSignature(context)],
      },
    ];
  },
};

export const classAttendance: ReportDefinition = {
  title: "report.classAttendance",
  category: "attendance",
  period: "month",
  async build(context, month) {
    const { t } = context;
    const { classes, records, days } = await loadAttendance(context.records, firstDateOf(month), lastDateOf(month));
    const dueDates = days.filter((day) => day.isDue).map((day) => day.date);
    const columns = [{ label: t("attendance.markedDays"), width: 14, align: "right" as const }, { label: t("attendance.missingEntries"), width: 14, align: "right" as const }, ...countColumns(t)];
    const rows = classes
      .map((schoolClass) => {
        const own = records.filter((record) => record.classId === schoolClass.id);
        const markedDates = new Set(own.map((record) => record.date));
        const missing = dueDates.filter((date) => !markedDates.has(date) && (!schoolClass.closedOn || schoolClass.closedOn > date)).length;
        const sum = (key: keyof Counts) => own.reduce((total, record) => total + record[key], 0);
        const counts = own.length ? countCells({ enrolled: sum("enrolled"), present: sum("present"), absent: sum("absent") }) : [null, null, null, null];
        return { isShown: own.length > 0 || !schoolClass.closedOn || schoolClass.closedOn > firstDateOf(month), cells: [schoolClass.grade, schoolClass.section, own.length, missing, ...counts] };
      })
      .filter((row) => row.isShown);
    const scopeRow = (scope: Scope): ReportRow => {
      const period = totalPeriod(days, scope);
      return { cells: [t(`attendance.${scope}`), period.markedDays, period.missingEntries, ...countCells(period)], isTotal: scope === "school" };
    };
    return [
      {
        title: t("report.classAttendance"),
        details: [...schoolDetails(context), monthDetail(context, month)],
        landscape: false,
        sections: [
          { kind: "table", columns: [{ label: t("class.class"), width: 9, align: "center" }, { label: t("class.section"), width: 9, align: "center" }, ...columns], rows },
          { kind: "table", heading: t("attendance.total"), columns: [{ label: t("attendance.group"), width: 18 }, ...columns], rows: SCOPES.map(scopeRow) },
          ...missingNote(t, totalPeriod(days, "school").missingEntries),
        ],
        signatures: [await headmasterSignature(context)],
      },
    ];
  },
};

export const yearlyAttendance: ReportDefinition = {
  title: "report.yearlyAttendance",
  category: "attendance",
  period: "year",
  async build(context, year) {
    const { t, language } = context;
    const months = monthsOfYear(year);
    const { days } = await loadAttendance(context.records, firstDateOf(months[0]!), lastDateOf(months.at(-1)!));
    const schoolTotal = totalPeriod(days, "school");
    return [
      {
        title: t("report.yearlyAttendance"),
        details: [...schoolDetails(context), `${t("school.academicYear")} - ${year}`],
        landscape: true,
        sections: [
          {
            kind: "table",
            columns: [
              { label: t("attendance.month"), width: 16 },
              { label: t("attendance.markedDays"), width: 11, align: "right" },
              { label: t("attendance.missingEntries"), width: 11, align: "right" },
              ...SCOPES.flatMap((scope) => countColumns(t).map((column) => ({ ...column, label: `${t(`attendance.${scope}`)} ${column.label}` }))),
            ],
            rows: [
              ...months.map((month): ReportRow => {
                const inMonth = days.filter((day) => monthOf(day.date) === month);
                const school = totalPeriod(inMonth, "school");
                const counts = SCOPES.map((scope) => totalPeriod(inMonth, scope)).flatMap((period) => (period.markedDays ? countCells(period) : [null, null, null, null]));
                return { cells: [monthLabel(language, month), school.markedDays, school.missingEntries, ...counts] };
              }),
              { cells: [t("attendance.total"), schoolTotal.markedDays, schoolTotal.missingEntries, ...SCOPES.flatMap((scope) => countCells(totalPeriod(days, scope)))], isTotal: true },
            ],
          },
          ...missingNote(t, schoolTotal.missingEntries),
        ],
        signatures: [await headmasterSignature(context)],
      },
    ];
  },
};
