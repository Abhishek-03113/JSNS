/* The school's staff, and the Google accounts that can open it. */
import { STAFF_ROLES } from "../../school/profile.ts";
import type { StaffRecord } from "../../school/store.ts";
import { addForm } from "../ui/addForm.ts";
import { button } from "../ui/button.ts";
import { confirmDialog } from "../ui/dialog.ts";
import { box, el, nest } from "../ui/dom.ts";
import { textInput } from "../ui/field.ts";
import { createForm, type Field } from "../ui/form.ts";
import { hint, itemRow } from "../ui/layout.ts";
import { run } from "../ui/save.ts";
import type { SchoolPage } from "./page.ts";

/** Long lists get a search box. */
const SEARCH_FROM = 9;

/** Asks, then removes. */
function removeButton(page: SchoolPage, input: { name: string; text: string; path: string }): HTMLButtonElement {
  const label = page.t("action.remove");
  return button(label, async (self) => {
    if (await confirmDialog({ title: input.name, text: input.text, confirm: label })) void run(self, () => page.save("DELETE", input.path, undefined, "state.removed"));
  }, { variant: "link", describe: `${label}, ${input.name}` });
}

export function accessList(page: SchoolPage, host: HTMLElement) {
  const { t, users, school } = page;
  const remove = (email: string) => removeButton(page, { name: email, text: t("school.removeAccessConfirm"), path: `/users/${encodeURIComponent(email)}` });
  host.append(
    hint(t("school.peopleHint")),
    box("rows", ...users.map((email) => itemRow(email, "", users.length > 1 && remove(email)))),
    addForm(t("settings.addPerson"), (onCancel) =>
      createForm({
        draftKey: `${school.id}.newUser`,
        fields: [{ name: "email", label: t("school.email"), kind: "email", isRequired: true }],
        submitLabel: t("action.add"),
        onCancel,
        onSubmit: (entered) => page.save("POST", "/users", entered),
      }),
    ),
  );
}

export function staffList(page: SchoolPage, host: HTMLElement) {
  const { t, staff, school } = page;
  const fields: Field[] = [
    { name: "name", label: t("staff.name"), kind: "text", isRequired: true },
    { name: "role", label: t("staff.role"), kind: "select", options: STAFF_ROLES.map((role) => ({ value: role, label: t(`staff.${role}`) })) },
    { name: "designation", label: t("staff.designation"), kind: "text" },
    { name: "subjects", label: t("staff.subjects"), kind: "text" },
    { name: "phone", label: t("staff.phone"), kind: "phone" },
    { name: "responsibilities", label: t("staff.responsibilities"), kind: "longText" },
  ];
  const staffForm = (existing: StaffRecord | null, onCancel: () => void) =>
    createForm({
      draftKey: `${school.id}.staff.${existing?.id ?? "new"}`,
      fields,
      values: existing ? { ...existing } : { role: "teacher" },
      submitLabel: t(existing ? "action.save" : "action.add"),
      onCancel,
      existing: existing ? undefined : staff,
      onSubmit: (entered, id) => page.save(existing ? "PUT" : "POST", existing ? `/staff/${existing.id}` : "/staff", existing ? entered : { ...entered, id }),
    });
  const memberRow = (member: StaffRecord) => {
    const detail = [t(`staff.${member.role}`), member.designation, member.subjects, member.phone].filter(Boolean).join(", ");
    const edit = button(t("action.edit"), () => {
      const form = staffForm(member, () => form.replaceWith(line));
      line.replaceWith(form);
      form.querySelector<HTMLElement>("input")?.focus();
    }, { variant: "link", describe: `${t("action.edit")}, ${member.name}` });
    const line = itemRow(member.name, detail, edit, removeButton(page, { name: member.name, text: t("staff.removeConfirm"), path: `/staff/${member.id}` }));
    return line;
  };

  const list = box("rows");
  const draw = (query: string) => {
    const wanted = query.trim().toLowerCase();
    const found = staff.filter((member) => [member.name, member.designation, member.subjects, member.responsibilities, t(`staff.${member.role}`)].some((value) => value.toLowerCase().includes(wanted)));
    list.replaceChildren(...found.map(memberRow), ...(found.length || !staff.length ? [] : [el("p", "empty", t("state.noMatch"))]));
  };
  draw("");
  const search = () => {
    const control = textInput("", draw, { type: "search", describe: t("action.search") });
    control.classList.add("search");
    control.placeholder = t("action.search");
    return control;
  };
  nest(host, staff.length >= SEARCH_FROM && search(), list, addForm(t("settings.addPerson"), (onCancel) => staffForm(null, onCancel)));
}
