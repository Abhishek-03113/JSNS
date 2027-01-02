/* Classes and sections: how many are enrolled and who teaches them. */
import { MAX_GRADE } from "../../school/attendance.ts";
import type { ClassRecord } from "../../school/store.ts";
import { FieldDrafts } from "../lib/drafts.ts";
import { addForm } from "../ui/addForm.ts";
import { button } from "../ui/button.ts";
import { confirmDialog } from "../ui/dialog.ts";
import { numberInput, selectInput, textInput } from "../ui/field.ts";
import { createForm } from "../ui/form.ts";
import { chip, hint } from "../ui/layout.ts";
import { run, saveBar } from "../ui/save.ts";
import { moveByKeys, table, type Row } from "../ui/table.ts";
import { classLabel, closedLabel, type SchoolPage } from "./page.ts";

/** As typed. */
interface Typed {
  section: string;
  enrolled: string;
  teacherId: string;
}
const drafts = new FieldDrafts<Typed>("classes");
const savedAs = ({ section, enrolled, teacherId }: ClassRecord): Typed => ({ section, enrolled: String(enrolled), teacherId: teacherId ?? "" });
const isSame = (a: Typed, b: Typed) => a.section.trim() === b.section && a.enrolled === b.enrolled && a.teacherId === b.teacherId;

export const openClasses = (page: SchoolPage) => page.classes.filter((schoolClass) => !schoolClass.closedOn);

export function classesTable(page: SchoolPage, host: HTMLElement) {
  const { t, school } = page;
  const teachers = [{ value: "", label: t("class.noTeacher") }, ...page.staff.filter(({ role }) => role === "teacher" || role === "headmaster").map(({ id, name }) => ({ value: id, label: name }))];
  const draft = drafts.get(school.id) ?? {};
  const edited = openClasses(page).map((schoolClass) => ({ schoolClass, typed: draft[schoolClass.id] ?? savedAs(schoolClass), mark: (_isWrong: boolean) => {} }));
  const changed = () => edited.filter(({ schoolClass, typed }) => !isSame(typed, savedAs(schoolClass)));
  const update = () => bar.update({ isDirty: changed().length > 0 });

  const bar = saveBar({
    label: t("action.save"),
    async onSave() {
      for (const row of edited) row.mark(false);
      const wrong = edited.find(({ typed }) => !/^\d+$/.test(typed.enrolled));
      if (wrong) {
        wrong.mark(true);
        bar.update({ isDirty: true, note: `${classLabel(wrong.schoolClass)}: ${t("error.whole_number")}` });
        return false;
      }
      for (const { schoolClass, typed } of structuredClone(changed().map(({ schoolClass, typed }) => ({ schoolClass, typed })))) {
        const next = { section: typed.section.trim(), enrolled: Number(typed.enrolled), teacherId: typed.teacherId || null };
        await page.send("PUT", `/classes/${schoolClass.id}`, { grade: schoolClass.grade, ...next });
        // If a later class fails, the ones already saved aren't sent again.
        drafts.settleFields(school.id, { [schoolClass.id]: typed }, { [schoolClass.id]: savedAs(schoolClass) });
        Object.assign(page.classes.find(({ id }) => id === schoolClass.id)!, next);
      }
      await page.refresh("state.saved");
    },
  });

  const rows = page.classes.map((schoolClass): Row => {
    const row = edited.find((candidate) => candidate.schoolClass === schoolClass);
    if (!row) return { cells: [String(schoolClass.grade), schoolClass.section, schoolClass.enrolled, "", chip(closedLabel(t, schoolClass.closedOn!))] };
    const name = classLabel(schoolClass);
    const set = (key: keyof Typed) => (value: string) => {
      row.typed[key] = value;
      drafts.keep(school.id, Object.fromEntries(changed().map(({ schoolClass, typed }) => [schoolClass.id, typed])));
      update();
    };
    const section = textInput(row.typed.section, set("section"), { describe: `${name}, ${t("class.section")}`, isReady: true, key: `section ${schoolClass.id}` });
    section.classList.add("count");
    const enrolled = numberInput(row.typed.enrolled, set("enrolled"), { isWhole: true, describe: `${name}, ${t("class.enrolled")}`, key: `enrolled ${schoolClass.id}` });
    row.mark = (isWrong) => {
      enrolled.setAttribute("aria-invalid", String(isWrong));
      if (isWrong) enrolled.focus();
    };
    const teacher = selectInput(teachers, row.typed.teacherId, set("teacherId"), { describe: `${name}, ${t("class.teacher")}`, isReady: true });
    const close = button(t("action.close"), async (self) => {
      if (await confirmDialog({ title: `${t("class.class")} ${name}`, text: t("class.closeConfirm"), confirm: t("action.close") })) void run(self, () => page.save("DELETE", `/classes/${schoolClass.id}`, undefined, "state.removed"));
    }, { variant: "link", describe: `${t("action.close")}, ${name}` });
    return { cells: [String(schoolClass.grade), section, enrolled, teacher, close] };
  });
  if (rows.length) {
    const sheet = table([{ label: t("class.class") }, { label: t("class.section") }, { label: t("class.enrolled"), isFill: true }, { label: t("class.teacher") }, { label: "" }], rows);
    moveByKeys(sheet, () => bar.element.querySelector<HTMLElement>("button:not([disabled])"));
    host.append(sheet, hint(t("settings.strengthHint")), bar.element);
    update();
  }
  host.append(
    addForm(t("settings.addClass"), (onCancel) =>
      createForm({
        draftKey: `${school.id}.newClass`,
        existing: page.classes,
        fields: [
          { name: "grade", label: t("class.class"), kind: "select", options: Array.from({ length: MAX_GRADE }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })) },
          { name: "section", label: t("class.section"), kind: "text", hint: t("class.sectionHint") },
          { name: "enrolled", label: t("class.enrolled"), kind: "number", isRequired: true },
          { name: "teacherId", label: t("class.teacher"), kind: "select", options: teachers },
        ],
        submitLabel: t("action.add"),
        onCancel,
        onSubmit: (entered, id) => page.save("POST", "/classes", { ...entered, id, grade: Number(entered.grade) }),
      }),
    ),
  );
}
