/* Profile, facilities, classes, staff and the activity log. */
import { classGroupOf, CLASS_GROUP_KEYS } from "../../school/attendance.ts";
import { formatDate } from "../../school/calendar.ts";
import { FACILITIES, FACILITY_NAMES, PROFILE_FIELDS, STAFF_ROLES } from "../../school/profile.ts";
import type { AuditEntry, ClassRecord, StaffRecord } from "../../school/store.ts";
import { el } from "../lib/ui.ts";
import { createForm, type Field } from "./form.ts";
import { button, classLabel, closedLabel, pageHead, panel, run, table, type SchoolPage, type Section } from "./page.ts";

export const profile: Section = (page, host) => {
  const { t, school } = page;
  const details = panel();
  const fields: Field[] = [
    { name: "name", label: t("school.name"), kind: "text", isRequired: true },
    ...PROFILE_FIELDS.map((name): Field => ({ name, label: t(`school.${name}`), kind: name === "phone" || name === "email" ? name : "text" })),
  ];
  details.append(
    createForm({
      fields,
      values: { name: school.name, ...school.profile },
      t,
      submitLabel: t("action.save"),
      onSubmit: ({ name, ...entered }) => page.save("PUT", "", { name, profile: entered, facilities: school.facilities }),
    }),
  );

  const people = panel(t("school.people"));
  const rows = el("div", "rows");
  for (const email of page.users) {
    const row = el("div", "item-row");
    row.append(el("span", "grow", email));
    if (page.users.length > 1) row.append(button(t("action.remove"), (self) => run(self, () => page.save("DELETE", `/users/${encodeURIComponent(email)}`, undefined, "state.removed")), "text-btn danger"));
    rows.append(row);
  }
  people.append(
    el("p", "hint", t("school.peopleHint")),
    rows,
    createForm({ fields: [{ name: "email", label: t("school.email"), kind: "email", isRequired: true }], t, submitLabel: t("action.add"), onSubmit: (entered) => page.save("POST", "/users", entered) }),
  );
  host.append(pageHead(t("nav.profile")), details, people);
};

export const facilities: Section = (page, host) => {
  const { t, school } = page;
  const kinds = { count: "number", yesNo: "yesNo", text: "longText" } as const;
  const box = panel();
  box.append(
    createForm({
      fields: FACILITY_NAMES.map((name) => ({ name, label: t(`facility.${name}`), kind: kinds[FACILITIES[name]] })),
      values: school.facilities,
      t,
      submitLabel: t("action.save"),
      onSubmit: (entered) => page.save("PUT", "", { name: school.name, profile: school.profile, facilities: entered }),
    }),
  );
  host.append(pageHead(t("nav.facilities")), box);
};

/** A panel that shows an add form, or the form for the row being edited. */
function editor(title: string, formFor: (close?: () => void) => HTMLFormElement): { box: HTMLElement; edit: (form: (close: () => void) => HTMLFormElement) => void } {
  const box = panel(title);
  const slot = el("div");
  const showAdd = () => slot.replaceChildren(formFor());
  showAdd();
  box.append(slot);
  return {
    box,
    edit(form) {
      slot.replaceChildren(form(showAdd));
      box.scrollIntoView({ block: "nearest" });
      slot.querySelector<HTMLElement>("input, select")?.focus();
    },
  };
}

export const classes: Section = (page, host) => {
  const { t } = page;
  const teachers = page.staff.filter((member) => member.role === "teacher" || member.role === "headmaster");
  const names = new Map(page.staff.map((member) => [member.id, member.name]));
  const fields: Field[] = [
    { name: "grade", label: t("class.class"), kind: "select", options: Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })) },
    { name: "section", label: t("class.section"), kind: "text", hint: t("class.sectionHint") },
    { name: "enrolled", label: t("class.enrolled"), kind: "number", isRequired: true },
    { name: "teacherId", label: t("class.teacher"), kind: "select", options: [{ value: "", label: t("class.noTeacher") }, ...teachers.map((member) => ({ value: member.id, label: member.name }))] },
  ];
  const classForm = (existing?: ClassRecord, onCancel?: () => void) =>
    createForm({
      fields,
      values: existing && { ...existing, grade: String(existing.grade) },
      t,
      submitLabel: t(existing ? "action.save" : "action.add"),
      onCancel,
      onSubmit: (entered) => page.save(existing ? "PUT" : "POST", existing ? `/classes/${existing.id}` : "/classes", { ...entered, grade: Number(entered.grade) }),
    });
  const { box, edit } = editor(t("nav.classes"), () => classForm());

  const open = page.classes.filter((schoolClass) => !schoolClass.closedOn);
  const enrolled = (list: ClassRecord[]) => list.reduce((sum, schoolClass) => sum + schoolClass.enrolled, 0);
  const rows = page.classes.map((schoolClass) => {
    const actions = el("div", "row end");
    if (schoolClass.closedOn) actions.append(el("span", "chip", closedLabel(t, schoolClass.closedOn)));
    else
      actions.append(
        button(t("action.edit"), () => edit((close) => classForm(schoolClass, close)), "text-btn"),
        button(t("action.close"), (self) => confirm(`${classLabel(schoolClass)}: ${t("class.closeConfirm")}`) && run(self, () => page.save("DELETE", `/classes/${schoolClass.id}`, undefined, "state.removed")), "text-btn danger"),
      );
    return { cells: [classLabel(schoolClass), schoolClass.enrolled, names.get(schoolClass.teacherId ?? "") ?? t("class.noTeacher"), actions] };
  });
  const groupRows = CLASS_GROUP_KEYS.map((group) => ({ cells: [t(`attendance.${group}`), enrolled(open.filter((c) => classGroupOf(c.grade) === group)), "", ""], isTotal: true }));
  host.append(pageHead(t("nav.classes")), box);
  if (rows.length) {
    const columns = [{ label: t("class.class") }, { label: t("class.enrolled"), isNumber: true }, { label: t("class.teacher") }, { label: "" }];
    host.append(table(columns, [...rows, ...groupRows, { cells: [t("class.total"), enrolled(open), "", ""], isTotal: true }]));
  }
};

export const staff: Section = (page, host) => {
  const { t } = page;
  const fields: Field[] = [
    { name: "name", label: t("staff.name"), kind: "text", isRequired: true },
    { name: "role", label: t("staff.role"), kind: "select", options: STAFF_ROLES.map((role) => ({ value: role, label: t(`staff.${role}`) })) },
    { name: "designation", label: t("staff.designation"), kind: "text" },
    { name: "subjects", label: t("staff.subjects"), kind: "text" },
    { name: "phone", label: t("staff.phone"), kind: "phone" },
    { name: "responsibilities", label: t("staff.responsibilities"), kind: "longText" },
  ];
  const staffForm = (existing?: StaffRecord, onCancel?: () => void) =>
    createForm({
      fields,
      values: existing ? { ...existing } : { role: "teacher" },
      t,
      submitLabel: t(existing ? "action.save" : "action.add"),
      onCancel,
      onSubmit: (entered) => page.save(existing ? "PUT" : "POST", existing ? `/staff/${existing.id}` : "/staff", entered),
    });
  const { box, edit } = editor(t("nav.staff"), () => staffForm());
  host.append(pageHead(t("nav.staff")), box);
  if (!page.staff.length) return;

  const list = el("div");
  const columns = (["staff.name", "staff.role", "staff.designation", "staff.subjects", "staff.phone"] as const).map((key) => ({ label: t(key) }));
  const draw = (query: string) => {
    const words = query.toLowerCase();
    const found = page.staff.filter((member) => [member.name, member.designation, member.subjects, member.responsibilities, t(`staff.${member.role}`)].some((value) => value.toLowerCase().includes(words)));
    const rows = found.map((member) => {
      const actions = el("div", "row end");
      actions.append(
        button(t("action.edit"), () => edit((close) => staffForm(member, close)), "text-btn"),
        button(t("action.remove"), (self) => confirm(`${member.name}: ${t("staff.removeConfirm")}`) && run(self, () => page.save("DELETE", `/staff/${member.id}`, undefined, "state.removed")), "text-btn danger"),
      );
      return { cells: [member.name, t(`staff.${member.role}`), member.designation, member.subjects, member.phone, actions] };
    });
    list.replaceChildren(rows.length ? table([...columns, { label: "" }], rows) : el("p", "empty", t("state.noMatch")));
  };
  const search = el("input", "input search");
  search.type = "search";
  search.placeholder = t("action.search");
  search.setAttribute("aria-label", t("action.search"));
  search.oninput = () => draw(search.value.trim());
  draw("");
  host.append(search, list);
};

export const activity: Section = async (page, host) => {
  const { t, language } = page;
  const { entries } = await page.get<{ entries: (Omit<AuditEntry, "createdAt"> & { createdAt: string })[] }>("/activity");
  host.append(pageHead(t("nav.activity")), el("p", "hint", t("activity.hint")));
  const list = el("div", "form-list");
  for (const entry of entries) {
    const details = el("details", "form-row more");
    const at = new Date(entry.createdAt);
    const time = at.toLocaleTimeString(language === "en" ? "en-IN" : "mr-IN-u-nu-latn", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
    const day = at.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    details.append(el("summary", undefined, `${t(`subject.${entry.subject}`)} · ${entry.userEmail} · ${formatDate(day)} ${time}`));
    for (const [label, value] of [[t("activity.before"), entry.before], [t("activity.after"), entry.after]] as const) {
      if (value) details.append(el("span", "stat-label", label), el("pre", "code", JSON.stringify(value, null, 2)));
    }
    list.append(details);
  }
  host.append(entries.length ? list : el("p", "empty", t("state.none")));
};
