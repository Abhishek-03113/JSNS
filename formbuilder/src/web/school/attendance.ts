import { attendancePercent, classGroupOf, SCOPES, type AttendanceRecord } from "../../school/attendance.ts";
import { addDays, isDate, today, weekdayOf } from "../../school/calendar.ts";
import { weekdayLabel } from "../../school/i18n.ts";
import type { AttendanceView } from "../../school/service.ts";
import type { ClassRecord } from "../../school/store.ts";
import { el } from "../lib/ui.ts";
import { button, chip, classLabel, dateInput, errorField, errorText, pageHead, panel, run, table, type SchoolPage, type Section } from "./page.ts";

/** Kept while moving between saves and days. */
let selectedDate = today();

export const attendance: Section = async (page, host) => {
  const { t, language } = page;
  const asked = new URLSearchParams(location.search).get("date");
  if (isDate(asked)) {
    selectedDate = asked;
    history.replaceState(null, "", location.pathname);
  }
  const goTo = (date: string) => {
    if (date > today()) return;
    selectedDate = date;
    page.redraw();
  };
  const picker = dateInput(selectedDate, goTo);
  picker.max = today();
  picker.setAttribute("aria-label", t("attendance.date"));
  const previous = button("‹", () => goTo(addDays(selectedDate, -1)));
  const next = button("›", () => goTo(addDays(selectedDate, 1)));
  previous.setAttribute("aria-label", "-1");
  next.setAttribute("aria-label", "+1");
  next.disabled = selectedDate >= today();
  const { records, days } = await page.get<AttendanceView>(`/attendance?from=${selectedDate}&to=${selectedDate}`);
  const day = days[0]!;
  host.append(pageHead(t("nav.attendance"), previous, picker, next, el("span", "muted", weekdayLabel(language, weekdayOf(selectedDate)))));

  if (day.isHoliday) {
    const notice = panel(t("state.holiday"));
    notice.append(el("p", "hint", t("attendance.holidayHint")));
    // A Sunday becomes a working day by choosing what was cooked.
    if (weekdayOf(selectedDate) === 0) {
      const link = el("a", undefined, t("meals.menu"));
      link.href = "/school/meals";
      notice.append(link);
    } else notice.append(button(t("attendance.makeWorking"), (self) => run(self, () => page.save("DELETE", `/days/${selectedDate}`))));
    host.append(notice);
    return;
  }
  const byClass = new Map(records.map((record) => [record.classId, record]));
  const open = page.classes.filter((schoolClass) => byClass.has(schoolClass.id) || !schoolClass.closedOn || schoolClass.closedOn > selectedDate);
  if (!open.length) {
    host.append(el("p", "empty", t("setup.needClasses")));
    return;
  }
  entryTable(page, host, open.map((schoolClass) => new EntryRow(page, schoolClass, byClass.get(schoolClass.id))), records.length === 0);
};

/** Typing either number works out the other. Leaving both empty means the class isn't marked. */
class EntryRow {
  readonly present = countInput();
  readonly absent = countInput();
  readonly status = el("div", "status-cell");
  readonly strength = el("span");
  enrolled: number;
  private onChange = () => {};

  constructor(
    private readonly page: SchoolPage,
    readonly schoolClass: ClassRecord,
    private readonly saved: AttendanceRecord | undefined,
  ) {
    this.enrolled = saved?.enrolled ?? schoolClass.enrolled;
    const name = classLabel(schoolClass);
    this.present.setAttribute("aria-label", `${name} ${page.t("attendance.present")}`);
    this.absent.setAttribute("aria-label", `${name} ${page.t("attendance.absent")}`);
    if (saved) {
      this.present.value = String(saved.present);
      this.absent.value = String(saved.absent);
    }
  }

  listen(onChange: () => void) {
    this.onChange = onChange;
    const link = (from: HTMLInputElement, to: HTMLInputElement) => {
      from.oninput = () => {
        const count = from.value === "" ? null : Number(from.value);
        to.value = count === null ? "" : count <= this.enrolled ? String(this.enrolled - count) : to.value;
        onChange();
      };
    };
    link(this.present, this.absent);
    link(this.absent, this.present);
  }

  get counts(): { present: number; absent: number } | null {
    return this.present.value === "" && this.absent.value === "" ? null : { present: Number(this.present.value), absent: Number(this.absent.value) };
  }
  get isBalanced() {
    const { counts } = this;
    return !counts || (counts.present >= 0 && counts.absent >= 0 && counts.present + counts.absent === this.enrolled);
  }
  get isChanged() {
    return (this.counts?.present ?? null) !== (this.saved?.present ?? null) || (this.counts !== null && this.enrolled !== this.saved?.enrolled);
  }

  private useStrength(enrolled: number) {
    this.enrolled = enrolled;
    if (this.present.value !== "") this.absent.value = String(Math.max(0, enrolled - Number(this.present.value)));
    this.onChange();
  }

  showStatus(error?: string) {
    const { t } = this.page;
    this.strength.textContent = String(this.enrolled);
    const warn = error ?? (this.isBalanced ? null : t("error.total_mismatch"));
    const invalid = String(warn !== null);
    this.present.setAttribute("aria-invalid", invalid);
    this.absent.setAttribute("aria-invalid", invalid);
    const state = warn ? chip(warn, true) : this.isChanged ? chip(t("state.unsaved"), true) : this.saved ? chip(t("state.saved")) : chip(t("state.notMarked"), true);
    this.status.replaceChildren(state);
    const current = this.schoolClass.enrolled;
    if (this.saved && this.enrolled !== current) {
      this.status.append(el("span", "muted", t("attendance.recordedStrength", { recorded: this.saved.enrolled, current })), button(t("attendance.useCurrent"), () => this.useStrength(current), "text-btn"));
    }
  }
}

function countInput(): HTMLInputElement {
  const input = el("input", "input count");
  input.type = "number";
  input.inputMode = "numeric";
  input.min = "0";
  return input;
}

function entryTable(page: SchoolPage, host: HTMLElement, rows: EntryRow[], canBeHoliday: boolean) {
  const { t } = page;
  const totals = el("div");
  const save = button(
    t("action.save"),
    (self) =>
      run(self, async () => {
        const entries = rows.filter((row) => row.isChanged).map((row) => ({ classId: row.schoolClass.id, ...(row.counts ?? { present: null, absent: null }) }));
        try {
          await page.save("PUT", "/attendance", { date: selectedDate, entries });
        } catch (error) {
          rows.find((row) => row.schoolClass.id === errorField(error))?.showStatus(errorText(error, t));
          throw error;
        }
      }).then(update),
    "btn btn-primary btn-lg",
  );
  const update = () => {
    for (const row of rows) row.showStatus();
    save.disabled = rows.some((row) => !row.isBalanced) || !rows.some((row) => row.isChanged);
    totals.replaceChildren(totalsTable(page, rows));
  };
  for (const row of rows) row.listen(update);
  const columns = [{ label: t("class.class") }, { label: t("class.enrolled"), isNumber: true }, { label: t("attendance.present"), isNumber: true }, { label: t("attendance.absent"), isNumber: true }, { label: t("attendance.status") }];
  const foot = el("div", "row");
  foot.append(save);
  if (canBeHoliday) foot.append(button(t("attendance.makeHoliday"), (self) => run(self, () => page.save("PUT", `/days/${selectedDate}`, { dish: null }))));
  host.append(el("p", "hint", t("attendance.sumHint")), table(columns, rows.map((row) => ({ cells: [classLabel(row.schoolClass), row.strength, row.present, row.absent, row.status] }))), foot, totals);
  update();
}

/** Live totals of what is on screen. */
function totalsTable({ t }: SchoolPage, rows: EntryRow[]): HTMLElement {
  const sums = SCOPES.map((scope) => {
    const inScope = rows.filter((row) => scope === "school" || classGroupOf(row.schoolClass.grade) === scope);
    const marked = inScope.filter((row) => row.counts && row.isBalanced);
    const sum = (value: (row: EntryRow) => number) => marked.reduce((total, row) => total + value(row), 0);
    const totals = { enrolled: sum((row) => row.enrolled), present: sum((row) => row.counts!.present), absent: sum((row) => row.counts!.absent) };
    const counts = marked.length ? [totals.enrolled, totals.present, totals.absent, attendancePercent(totals)?.toFixed(2) ?? null] : [null, null, null, null];
    return { cells: [t(`attendance.${scope}`), `${marked.length} / ${inScope.length}`, ...counts], isTotal: scope === "school" };
  });
  const numbers = (["attendance.classesMarked", "class.enrolled", "attendance.present", "attendance.absent", "attendance.percent"] as const).map((key) => ({ label: t(key), isNumber: true }));
  return table([{ label: t("attendance.group") }, ...numbers], sums);
}
