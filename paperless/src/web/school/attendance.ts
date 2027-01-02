/* The day's attendance: one number per class, its totals and the save bar. */
import { attendancePercent, classGroupOf, SCOPES, type AttendanceRecord, type Scope } from "../../school/attendance.ts";
import type { AttendanceView } from "../../school/service.ts";
import type { ClassRecord } from "../../school/store.ts";
import { FieldDrafts } from "../lib/drafts.ts";
import { errorField, errorText } from "../lib/errors.ts";
import { button, linkTo } from "../ui/button.ts";
import { box, el, setFigure } from "../ui/dom.ts";
import { numberInput } from "../ui/field.ts";
import { chip, hint, panel } from "../ui/layout.ts";
import { tick } from "../ui/icons.ts";
import { run, saveBar } from "../ui/save.ts";
import { moveByKeys, table } from "../ui/table.ts";
import { classLabel, type SchoolPage } from "./page.ts";
import { endTip } from "./tip.ts";

interface Typed {
  present: string;
  enrolled: number;
}
/** Numbers typed but not saved, by class. */
const drafts = new FieldDrafts<Typed>("attendance");
const draftKey = (page: SchoolPage, date: string) => `${page.school.id}.${date}`;
/** Days with numbers that were typed and never saved. */
export const unsavedDays = (page: SchoolPage) => drafts.keysUnder(`${page.school.id}.`).sort();

/** One class. An empty box means the class isn't marked, which is not the same as 0. */
class ClassEntry {
  readonly strength = el("span");
  readonly input: HTMLInputElement;
  readonly absent = el("span");
  readonly status = box("status-cell");
  enrolled: number;
  private serverProblem: string | null = null;

  constructor(
    private readonly page: SchoolPage,
    readonly schoolClass: ClassRecord,
    private readonly saved: AttendanceRecord | undefined,
    typed: Typed | undefined,
    private readonly onChange: () => void,
  ) {
    const strength = saved?.enrolled ?? schoolClass.enrolled;
    // The class may have changed since the draft was typed.
    this.enrolled = typed?.enrolled === schoolClass.enrolled ? typed.enrolled : strength;
    this.input = numberInput(typed?.present ?? saved?.present ?? "", () => this.changed(), { isWhole: true, key: schoolClass.id, describe: `${page.t("class.class")} ${classLabel(schoolClass)}, ${page.t("attendance.present")}` });
  }

  set(present: number, enrolled = this.enrolled) {
    this.input.value = String(present);
    this.enrolled = enrolled;
    this.changed();
  }
  private changed() {
    this.serverProblem = null;
    this.onChange();
  }

  /** What a draft would say for the saved entry. */
  get untouched(): Typed {
    return { present: String(this.saved?.present ?? ""), enrolled: this.saved?.enrolled ?? this.schoolClass.enrolled };
  }
  get typed(): Typed {
    return { present: this.input.value, enrolled: this.enrolled };
  }
  get isEmpty() {
    return this.input.value === "" && !this.input.validity.badInput;
  }
  get isChanged() {
    return this.isEmpty ? this.saved !== undefined : this.input.value !== String(this.saved?.present ?? "") || this.enrolled !== this.saved?.enrolled;
  }
  get problem(): string | null {
    if (this.isEmpty) return null;
    const count = this.input.value === "" ? NaN : Number(this.input.value);
    if (!Number.isInteger(count) || count < 0) return this.page.t("error.whole_number");
    return count > this.enrolled ? this.page.t("today.onlyEnrolled", { count: this.enrolled }) : null;
  }
  get counts(): { present: number; absent: number } | null {
    if (this.isEmpty || this.problem) return null;
    const present = Number(this.input.value);
    return { present, absent: this.enrolled - present };
  }

  refuse(problem: string) {
    this.serverProblem = problem;
    this.draw();
    this.input.focus();
  }
  draw() {
    const { t } = this.page;
    const { counts } = this;
    const problem = this.serverProblem ?? this.problem;
    this.strength.textContent = String(this.enrolled);
    this.absent.textContent = String(counts?.absent ?? "–");
    this.input.setAttribute("aria-invalid", String(problem !== null));
    this.status.replaceChildren();
    if (problem) {
      const note = el("span", "note", problem);
      note.setAttribute("role", "alert");
      this.status.append(note);
    } else if (this.isEmpty) this.status.append(button(t("today.allPresent"), () => this.set(this.enrolled), { variant: "link", describe: `${t("class.class")} ${classLabel(this.schoolClass)}, ${t("today.allPresent")}` }));
    else if (counts?.present === 0 && this.enrolled) this.status.append(chip(t("today.nobody"), "warn"));
    else if (!this.isChanged) this.status.append(tick(true));
    const current = this.schoolClass.enrolled;
    if (this.saved && this.enrolled !== current) {
      this.status.append(
        el("span", "muted", t("attendance.recordedStrength", { recorded: this.saved.enrolled, current })),
        button(t("attendance.useCurrent"), () => this.set(Math.min(current, Number(this.input.value)), current), { variant: "link" }),
      );
    }
  }
}

/** `showPlates` is told how many children are present, by grade. null while nothing is filled. */
export function attendanceSheet(page: SchoolPage, { records }: AttendanceView, showPlates: (countOf: (isIn: (grade: number) => boolean) => number | null) => void): HTMLElement[] {
  const { t } = page;
  const { date } = page.shown;
  const key = draftKey(page, date);
  const typed = drafts.get(key) ?? {};
  const byClass = new Map(records.filter((record) => record.date === date).map((record) => [record.classId, record]));
  const open = page.classes.filter((schoolClass) => byClass.has(schoolClass.id) || !schoolClass.closedOn || schoolClass.closedOn > date);
  if (!open.length) return [panel(undefined, hint(t("setup.classesHint")), linkTo(t("nav.classes"), "/school/classes"))];

  const entries = open.map((schoolClass) => new ClassEntry(page, schoolClass, byClass.get(schoolClass.id), typed[schoolClass.id], () => changed()));
  const inScope = (scope: Scope) => entries.filter(({ schoolClass }) => scope === "school" || classGroupOf(schoolClass.grade) === scope);
  const totals = SCOPES.filter((scope) => scope === "school" || (inScope(scope).length && inScope(scope).length < entries.length)).map((scope) => ({ scope, strength: el("span"), present: el("span"), absent: el("span"), note: el("span") }));

  const filledBar = box("progress", el("span"));
  const filledText = el("span", "hint");
  const rest = button(t("today.restPresent"), () => entries.filter((entry) => entry.isEmpty).forEach((entry) => entry.set(entry.enrolled)), { key: "rest" });
  const holiday = button(t("attendance.makeHoliday"), (self) => void run(self, () => page.save("PUT", `/days/${date}`, { dish: null })), { variant: "link" });
  const bar = saveBar({ label: t("action.save"), onSave: save, after: [rest, holiday] });

  async function save() {
    const sent = entries.filter((entry) => entry.isChanged).map((entry) => ({ entry, typed: entry.typed }));
    try {
      await page.send("PUT", "/attendance", { date, entries: sent.map(({ entry }) => ({ classId: entry.schoolClass.id, ...(entry.counts ?? { present: null, absent: null }) })) });
    } catch (error) {
      entries.find((entry) => entry.schoolClass.id === errorField(error))?.refuse(errorText(error));
      throw error;
    }
    drafts.settleFields(key, Object.fromEntries(sent.map(({ entry, typed }) => [entry.schoolClass.id, typed])), Object.fromEntries(sent.map(({ entry }) => [entry.schoolClass.id, entry.untouched])));
    endTip(page.school.id, "today");
    await page.refresh("state.saved");
  }
  function changed() {
    drafts.keep(key, Object.fromEntries(entries.filter((entry) => entry.isChanged).map((entry) => [entry.schoolClass.id, entry.typed])));
    update();
  }

  function update() {
    for (const entry of entries) entry.draw();
    const filled = entries.filter((entry) => !entry.isEmpty).length;
    const isDirty = entries.some((entry) => entry.isChanged);
    const isBlocked = entries.some((entry) => entry.problem);
    (filledBar.firstElementChild as HTMLElement).style.width = `${(filled / entries.length) * 100}%`;
    filledText.textContent = t("today.filled", { count: filled, total: entries.length });
    rest.disabled = filled === entries.length;
    const left = entries.length - filled;
    bar.update({
      isDirty,
      isBlocked,
      note: isBlocked ? t("today.fixFirst") : isDirty ? (left ? t("today.progress", { count: left }) : t("state.unsaved")) : !filled ? "" : left ? t("today.savedPart", { count: left }) : t("today.saved"),
    });
    for (const { scope, strength, present, absent, note } of totals) {
      const all = inScope(scope);
      const marked = all.flatMap((entry) => (entry.counts ? [{ ...entry.counts, enrolled: entry.enrolled }] : []));
      const sum = (of: "present" | "absent" | "enrolled") => marked.reduce((total, entry) => total + entry[of], 0);
      strength.textContent = String(all.reduce((total, entry) => total + entry.enrolled, 0));
      setFigure(present, marked.length ? String(sum("present")) : "–");
      setFigure(absent, marked.length ? String(sum("absent")) : "–");
      note.textContent = !marked.length ? "" : marked.length < all.length ? `${marked.length} / ${all.length}` : `${attendancePercent({ present: sum("present"), enrolled: sum("enrolled") })?.toFixed(2) ?? "–"}%`;
    }
    showPlates((isIn) => {
      const counted = entries.filter((entry) => entry.counts && isIn(entry.schoolClass.grade));
      return counted.length ? counted.reduce((total, entry) => total + entry.counts!.present, 0) : null;
    });
  }

  const sheet = table(
    [{ label: t("class.class") }, { label: t("class.enrolled"), isNumber: true }, { label: t("attendance.present"), isFill: true }, { label: t("attendance.absent"), isNumber: true }, { label: "" }],
    [
      ...entries.map((entry) => ({ cells: [classLabel(entry.schoolClass), entry.strength, entry.input, entry.absent, entry.status] })),
      ...totals.map(({ scope, strength, present, absent, note }) => ({ cells: [t(`attendance.${scope}`), strength, present, absent, note], isTotal: true })),
    ],
  );
  sheet.classList.add("attendance-sheet");
  moveByKeys(sheet, () => bar.element.querySelector<HTMLElement>("button:not([disabled])"));
  update();
  return [box("progress-head", filledBar, filledText), sheet, bar.element];
}
