/* Things that rarely change, each opening in its place on one page. The address names the open one. */
import { FACILITIES, FACILITY_NAMES, PROFILE_FIELDS } from "../../school/profile.ts";
import type { MessageKey } from "../../school/i18n.ts";
import { linkTo } from "../ui/button.ts";
import { box, el, nest } from "../ui/dom.ts";
import { createForm } from "../ui/form.ts";
import { chip, hiddenTitle } from "../ui/layout.ts";
import { loadInto, skeletonLines } from "../ui/loading.ts";
import { activity } from "./activity.ts";
import { classesTable, openClasses } from "./classes.ts";
import type { Section, SchoolPage } from "./page.ts";
import { accessList, staffList } from "./people.ts";

interface Setting {
  title: MessageKey;
  why: MessageKey;
  status(page: SchoolPage): HTMLElement;
  /** Draws itself into an empty element when it is opened. */
  draw: Section;
}
const isFilled = (value: unknown) => value !== null && value !== undefined && value !== "";
const filledChip = ({ t }: SchoolPage, values: unknown[], tone: "" | "warn" = "") => chip(t("state.filled", { count: values.filter(isFilled).length, total: values.length }), tone);
const peopleChip = ({ t }: SchoolPage, count: number, tone: "" | "warn" = "") => chip(t("settings.people", { count }), tone);

export const SETTINGS = {
  classes: {
    title: "nav.classes",
    why: "settings.classesWhy",
    status(page) {
      const open = openClasses(page);
      return chip(page.t("setup.total", { students: open.reduce((sum, { enrolled }) => sum + enrolled, 0), classes: open.length }));
    },
    draw: classesTable,
  },
  profile: {
    title: "nav.profile",
    why: "settings.profileWhy",
    status: (page) => filledChip(page, PROFILE_FIELDS.map((name) => page.school.profile[name]), page.school.profile.udise ? "" : "warn"),
    draw: profileForm,
  },
  staff: { title: "nav.staff", why: "settings.staffWhy", status: (page) => peopleChip(page, page.staff.length, page.staff.some(({ role }) => role === "cook") ? "" : "warn"), draw: staffList },
  facilities: {
    title: "nav.facilities",
    why: "settings.facilitiesWhy",
    status: (page) => filledChip(page, FACILITY_NAMES.map((name) => page.school.facilities[name])),
    draw: facilitiesForm,
  },
  access: { title: "nav.access", why: "settings.accessWhy", status: (page) => peopleChip(page, page.users.length), draw: accessList },
  activity: { title: "nav.activity", why: "settings.activityWhy", status: ({ t }) => chip(t("settings.automatic")), draw: activity },
} satisfies Record<string, Setting>;
export type SettingName = keyof typeof SETTINGS;

export const settings =
  (opened: SettingName | null): Section =>
  async (page, host) => {
    const { t } = page;
    const list = box("panel");
    const close = (except: HTMLElement) => list.querySelectorAll<HTMLDetailsElement>(".setting[open]").forEach((other) => other !== except && (other.open = false));
    for (const [name, setting] of Object.entries(SETTINGS) as [SettingName, Setting][]) {
      const body = box("setting-body");
      const load = async () => {
        const content = box("");
        await setting.draw(page, content);
        return [...content.childNodes];
      };
      const title = nest(el("span", "grow"), el("b", undefined, t(setting.title)), el("span", "hint", t(setting.why)));
      const part = nest(el("details", "setting"), nest(el("summary"), title, setting.status(page)), body);
      if (name === opened) {
        part.open = true;
        body.append(...(await load()));
      }
      // The browser also reports the part that starts open; only a change of address matters.
      part.ontoggle = () => {
        if (part.open) {
          close(part);
          page.showAddress(`/school/${name}`);
          if (!body.childElementCount) void loadInto(body, skeletonLines(3), load);
        } else if (list.isConnected && !list.querySelector(".setting[open]")) page.showAddress("/school/settings");
      };
      list.append(part);
    }
    const apps = linkTo("", "/connectors", { variant: "plain" });
    apps.className = "setting-link";
    nest(apps, nest(el("span", "grow"), el("b", undefined, t("nav.apps")), el("br"), el("span", "hint", t("settings.appsWhy"))), el("span", undefined, "›"));
    list.append(apps);
    host.append(hiddenTitle(t("nav.settings")), list);
  };

function profileForm(page: SchoolPage, host: HTMLElement) {
  const { t, school } = page;
  host.append(
    createForm({
      draftKey: `${school.id}.profile`,
      fields: [
        { name: "name", label: t("school.name"), kind: "text", isRequired: true },
        ...PROFILE_FIELDS.map((name) => ({ name, label: t(`school.${name}`), kind: name === "phone" || name === "email" ? name : ("text" as const) })),
      ],
      values: { name: school.name, ...school.profile },
      submitLabel: t("action.save"),
      onSubmit: ({ name, ...entered }) => page.save("PUT", "", { name, profile: entered, facilities: school.facilities }),
    }),
  );
}

function facilitiesForm(page: SchoolPage, host: HTMLElement) {
  const { t, school } = page;
  const kinds = { count: "number", yesNo: "yesNo", text: "longText" } as const;
  host.append(
    createForm({
      draftKey: `${school.id}.facilities`,
      fields: FACILITY_NAMES.map((name) => ({ name, label: t(`facility.${name}`), kind: kinds[FACILITIES[name]] })),
      values: school.facilities,
      submitLabel: t("action.save"),
      onSubmit: (entered) => page.save("PUT", "", { name: school.name, profile: school.profile, facilities: entered }),
    }),
  );
}
