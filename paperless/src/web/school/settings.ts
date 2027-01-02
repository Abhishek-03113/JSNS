/* Things that rarely change: classes, staff, school details, facilities, access and the history of changes. */
import { MAX_GRADE } from "../../school/attendance.ts";
import { formatDate } from "../../school/calendar.ts";
import type { MessageKey } from "../../school/i18n.ts";
import { FACILITIES, FACILITY_NAMES, PROFILE_FIELDS, STAFF_ROLES } from "../../school/profile.ts";
import type { AuditEntry, ClassRecord, StaffRecord } from "../../school/store.ts";
import { el, toast } from "../lib/ui.ts";
import { createForm, type Field } from "./form.ts";
import { button, chip, classLabel, closedLabel, errorText, pageHead, run, selectInput, table, type SchoolPage, type Section } from "./page.ts";

interface Setting {
  title: MessageKey;
  why: MessageKey;
  status(page: SchoolPage): HTMLElement | null;
  /** Draws itself into an empty element when it is opened. */
  draw: Section;
}
const isFilled = (value: unknown) => value !== null && value !== undefined && value !== "";
const filledChip = ({ t }: SchoolPage, count: number, total: number, tone: "" | "warn" = "") => chip(t("state.filled", { count, total }), tone);

export const SETTINGS = {
  classes: {
    title: "nav.classes",
    why: "settings.classesWhy",
    status(page) {
      const open = openClasses(page);
      return chip(page.t("setup.total", { students: open.reduce((sum, { enrolled }) => sum + enrolled, 0), classes: open.length }));
    },
    draw: drawClasses,
  },
  profile: {
    title: "nav.profile",
    why: "settings.profileWhy",
    status: (page) => filledChip(page, PROFILE_FIELDS.filter((name) => isFilled(page.school.profile[name])).length, PROFILE_FIELDS.length, page.school.profile.udise ? "" : "warn"),
    draw: drawProfile,
  },
  staff: { title: "nav.staff", why: "settings.staffWhy", status: ({ t, staff }) => chip(t("settings.people", { count: staff.length }), staff.some(({ role }) => role === "cook") ? "" : "warn"), draw: drawStaff },
  facilities: {
    title: "nav.facilities",
    why: "settings.facilitiesWhy",
    status: (page) => filledChip(page, FACILITY_NAMES.filter((name) => isFilled(page.school.facilities[name])).length, FACILITY_NAMES.length),
    draw: drawFacilities,
  },
  access: { title: "nav.access", why: "settings.accessWhy", status: ({ t, users }) => chip(t("settings.people", { count: users.length })), draw: drawAccess },
  activity: { title: "nav.activity", why: "settings.activityWhy", status: ({ t }) => chip(t("settings.automatic")), draw: drawActivity },
} satisfies Record<string, Setting>;
export type SettingName = keyof typeof SETTINGS;

/** Every setting on one page. The address names the open one. */
export const settings =
  (opened: SettingName | null): Section =>
  async (page, host) => {
    const { t } = page;
    const list = el("div", "panel");
    list.dataset.tour = "settings";
    for (const [name, setting] of Object.entries(SETTINGS) as [SettingName, Setting][]) {
      const box = el("details", "setting");
      const body = el("div", "setting-body");
      const summary = el("summary");
      const title = el("span", "grow");
      title.append(el("b", undefined, t(setting.title)), el("span", "hint", t(setting.why)));
      const status = setting.status(page);
      summary.append(title, ...(status ? [status] : []));
      box.append(summary, body);
      const draw = async () => {
        if (body.childElementCount) return;
        try {
          await setting.draw(page, body);
        } catch (error) {
          body.replaceChildren(el("p", "status error", errorText(error, t)));
        }
      };
      if (name === opened) {
        box.open = true;
        await draw();
      }
      // The browser also reports the box that starts open; only a change of address matters.
      box.ontoggle = () => {
        const path = `/school/${name}`;
        if (box.open) {
          for (const other of list.querySelectorAll<HTMLDetailsElement>(".setting[open]")) if (other !== box) other.open = false;
          history.replaceState(null, "", path);
          void draw();
        } else if (location.pathname === path) history.replaceState(null, "", "/school/settings");
      };
      list.append(box);
    }
    const apps = el("a", "setting-link");
    apps.href = "/connectors";
    const text = el("span", "grow");
    text.append(el("b", undefined, t("nav.apps")), el("br"), el("span", "hint", t("settings.appsWhy")));
    apps.append(text, el("span", undefined, "›"));
    list.append(apps);
    host.append(pageHead(t("nav.settings")), list);
  };

const openClasses = (page: SchoolPage) => page.classes.filter((schoolClass) => !schoolClass.closedOn);

function drawClasses(page: SchoolPage, host: HTMLElement) {
  const { t } = page;
  const teachers = [{ value: "", label: t("class.noTeacher") }, ...page.staff.filter(({ role }) => role === "teacher" || role === "headmaster").map(({ id, name }) => ({ value: id, label: name }))];
  const edited = new Map<string, { schoolClass: ClassRecord; read(): Pick<ClassRecord, "section" | "enrolled" | "teacherId">; mark(isWrong: boolean): void }>();
  const isChanged = ({ schoolClass, read }: { schoolClass: ClassRecord; read(): Pick<ClassRecord, "section" | "enrolled" | "teacherId"> }) => {
    const { section, enrolled, teacherId } = read();
    return section !== schoolClass.section || enrolled !== schoolClass.enrolled || teacherId !== schoolClass.teacherId;
  };
  const update = () => (save.disabled = ![...edited.values()].some(isChanged));

  const rows = page.classes.map((schoolClass) => {
    if (schoolClass.closedOn) return { cells: [String(schoolClass.grade), schoolClass.section, schoolClass.enrolled, "", chip(closedLabel(t, schoolClass.closedOn))] };
    const name = classLabel(schoolClass);
    const section = el("input", "input count ready");
    section.value = schoolClass.section;
    section.setAttribute("aria-label", `${name}, ${t("class.section")}`);
    const enrolled = el("input", "input count");
    Object.assign(enrolled, { type: "number", inputMode: "numeric", min: "0", value: schoolClass.enrolled });
    enrolled.setAttribute("aria-label", `${name}, ${t("class.enrolled")}`);
    const teacher = selectInput(teachers, schoolClass.teacherId ?? "", update);
    teacher.classList.add("ready");
    teacher.setAttribute("aria-label", `${name}, ${t("class.teacher")}`);
    section.oninput = enrolled.oninput = update;
    edited.set(schoolClass.id, {
      schoolClass,
      read: () => ({ section: section.value.trim(), enrolled: enrolled.value === "" ? NaN : Number(enrolled.value), teacherId: teacher.value || null }),
      mark: (isWrong) => enrolled.setAttribute("aria-invalid", String(isWrong)),
    });
    const close = button(t("action.close"), (self) => confirm(`${name}: ${t("class.closeConfirm")}`) && run(self, () => page.save("DELETE", `/classes/${schoolClass.id}`, undefined, "state.removed")), "link");
    return { cells: [String(schoolClass.grade), section, enrolled, teacher, close] };
  });

  const save = button(
    t("action.save"),
    (self) =>
      run(self, async () => {
        for (const row of edited.values()) {
          const isWrong = !Number.isInteger(row.read().enrolled);
          row.mark(isWrong);
          if (isWrong) return toast(t("error.whole_number"));
        }
        for (const row of edited.values()) {
          if (!isChanged(row)) continue;
          const { schoolClass } = row;
          await page.send("PUT", `/classes/${schoolClass.id}`, { grade: schoolClass.grade, ...row.read() });
          // If a later class fails, the ones already saved aren't sent again.
          Object.assign(schoolClass, row.read());
        }
        await page.refresh("state.saved");
      }).finally(update),
    "btn btn-primary",
  );
  update();
  if (rows.length) {
    host.append(
      table([{ label: t("class.class") }, { label: t("class.section") }, { label: t("class.enrolled"), isFill: true }, { label: t("class.teacher") }, { label: "" }], rows),
      el("p", "hint", t("settings.strengthHint")),
      save,
    );
  }
  host.append(
    addForm(t("settings.addClass"), (onCancel) =>
      createForm({
        fields: [
          { name: "grade", label: t("class.class"), kind: "select", options: Array.from({ length: MAX_GRADE }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })) },
          { name: "section", label: t("class.section"), kind: "text", hint: t("class.sectionHint") },
          { name: "enrolled", label: t("class.enrolled"), kind: "number", isRequired: true },
          { name: "teacherId", label: t("class.teacher"), kind: "select", options: teachers },
        ],
        t,
        submitLabel: t("action.add"),
        onCancel,
        onSubmit: (entered) => page.save("POST", "/classes", { ...entered, grade: Number(entered.grade) }),
      }),
    ),
  );
}

/** A button that turns into a form, and back when cancelled. */
function addForm(label: string, formFor: (onCancel: () => void) => HTMLFormElement): HTMLElement {
  const slot = el("div");
  const close = () =>
    slot.replaceChildren(
      button(label, () => {
        slot.replaceChildren(formFor(close));
        slot.querySelector<HTMLElement>("input, select")?.focus();
      }),
    );
  close();
  return slot;
}

function drawProfile(page: SchoolPage, host: HTMLElement) {
  const { t, school } = page;
  const fields: Field[] = [
    { name: "name", label: t("school.name"), kind: "text", isRequired: true },
    ...PROFILE_FIELDS.map((name): Field => ({ name, label: t(`school.${name}`), kind: name === "phone" || name === "email" ? name : "text" })),
  ];
  host.append(
    createForm({
      fields,
      values: { name: school.name, ...school.profile },
      t,
      submitLabel: t("action.save"),
      onSubmit: ({ name, ...entered }) => page.save("PUT", "", { name, profile: entered, facilities: school.facilities }),
    }),
  );
}

function drawFacilities(page: SchoolPage, host: HTMLElement) {
  const { t, school } = page;
  const kinds = { count: "number", yesNo: "yesNo", text: "longText" } as const;
  host.append(
    createForm({
      fields: FACILITY_NAMES.map((name) => ({ name, label: t(`facility.${name}`), kind: kinds[FACILITIES[name]] })),
      values: school.facilities,
      t,
      submitLabel: t("action.save"),
      onSubmit: (entered) => page.save("PUT", "", { name: school.name, profile: school.profile, facilities: entered }),
    }),
  );
}

function drawAccess(page: SchoolPage, host: HTMLElement) {
  const { t } = page;
  const rows = el("div", "rows");
  for (const email of page.users) {
    const row = el("div", "item-row");
    row.append(el("span", "grow", email));
    if (page.users.length > 1) row.append(button(t("action.remove"), (self) => run(self, () => page.save("DELETE", `/users/${encodeURIComponent(email)}`, undefined, "state.removed")), "link"));
    rows.append(row);
  }
  host.append(
    el("p", "hint", t("school.peopleHint")),
    rows,
    addForm(t("settings.addPerson"), (onCancel) =>
      createForm({ fields: [{ name: "email", label: t("school.email"), kind: "email", isRequired: true }], t, submitLabel: t("action.add"), onCancel, onSubmit: (entered) => page.save("POST", "/users", entered) }),
    ),
  );
}

/** Long lists get a search box. */
const SEARCH_FROM = 9;

function drawStaff(page: SchoolPage, host: HTMLElement) {
  const { t } = page;
  const fields: Field[] = [
    { name: "name", label: t("staff.name"), kind: "text", isRequired: true },
    { name: "role", label: t("staff.role"), kind: "select", options: STAFF_ROLES.map((role) => ({ value: role, label: t(`staff.${role}`) })) },
    { name: "designation", label: t("staff.designation"), kind: "text" },
    { name: "subjects", label: t("staff.subjects"), kind: "text" },
    { name: "phone", label: t("staff.phone"), kind: "phone" },
    { name: "responsibilities", label: t("staff.responsibilities"), kind: "longText" },
  ];
  const staffForm = (existing: StaffRecord | undefined, onCancel: () => void) =>
    createForm({
      fields,
      values: existing ? { ...existing } : { role: "teacher" },
      t,
      submitLabel: t(existing ? "action.save" : "action.add"),
      onCancel,
      onSubmit: (entered) => page.save(existing ? "PUT" : "POST", existing ? `/staff/${existing.id}` : "/staff", entered),
    });
  const draw = (query: string) => {
    const words = query.toLowerCase();
    const found = page.staff.filter((member) => [member.name, member.designation, member.subjects, member.responsibilities, t(`staff.${member.role}`)].some((value) => value.toLowerCase().includes(words)));
    list.replaceChildren(
      ...found.map((member) => {
        const row = el("div", "item-row");
        const text = el("div", "grow");
        text.append(el("b", undefined, member.name), el("p", "hint", [t(`staff.${member.role}`), member.designation, member.subjects, member.phone].filter(Boolean).join(", ")));
        row.append(
          text,
          button(
            t("action.edit"),
            () => {
              const form = staffForm(member, () => form.replaceWith(row));
              row.replaceWith(form);
              form.querySelector<HTMLElement>("input")?.focus();
            },
            "link",
          ),
          button(t("action.remove"), (self) => confirm(`${member.name}: ${t("staff.removeConfirm")}`) && run(self, () => page.save("DELETE", `/staff/${member.id}`, undefined, "state.removed")), "link"),
        );
        return row;
      }),
      ...(found.length || !page.staff.length ? [] : [el("p", "empty", t("state.noMatch"))]),
    );
  };
  const list = el("div", "rows");
  draw("");
  if (page.staff.length >= SEARCH_FROM) {
    const search = el("input", "input search");
    search.type = "search";
    search.placeholder = t("action.search");
    search.setAttribute("aria-label", t("action.search"));
    search.oninput = () => draw(search.value.trim());
    host.append(search);
  }
  host.append(list, addForm(t("settings.addPerson"), (onCancel) => staffForm(undefined, onCancel)));
}

async function drawActivity(page: SchoolPage, host: HTMLElement) {
  const { t, language } = page;
  const { entries } = await page.get<{ entries: (Omit<AuditEntry, "createdAt"> & { createdAt: string })[] }>("/activity");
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
}
