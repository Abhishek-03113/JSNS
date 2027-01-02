/* What changed, when and by whom, in words instead of stored values. */
import { formatDate, monthOf } from "../../school/calendar.ts";
import { dayLabel, monthLabel, type MessageKey } from "../../school/i18n.ts";
import type { MealNorms, Quantities } from "../../school/meals/norms.ts";
import { FOOD_ITEMS } from "../../school/meals/norms.ts";
import { rationOf } from "../../school/meals/defaultNorms.ts";
import { CLASS_GROUP_KEYS } from "../../school/attendance.ts";
import { FACILITY_NAMES, PROFILE_FIELDS } from "../../school/profile.ts";
import type { AuditEntry } from "../../school/store.ts";
import type { StockEntryKind } from "../../school/meals/accounts.ts";
import { button } from "../ui/button.ts";
import { box, el } from "../ui/dom.ts";
import { chip, hint } from "../ui/layout.ts";
import { run } from "../ui/save.ts";
import { classLabel, type Section, type SchoolPage } from "./page.ts";
import { stockKindLabel } from "./stock.ts";

type Entry = Omit<AuditEntry, "createdAt"> & { createdAt: string };
/** As stored: whatever the record held then. Older entries may lack newer fields. */
type Stored = Record<string, unknown>;
interface Fact {
  label: string;
  before: string;
  after: string;
}
interface Story {
  /** What it was about, such as a class or a day. */
  about: string;
  facts: Fact[];
}
const ZONE = "Asia/Kolkata";

/** Reads one kind of entry. `value` is null on the side that has nothing. */
type Reader = (page: SchoolPage, before: Stored | null, after: Stored | null) => Story;

const text = (value: unknown) => (value === null || value === undefined ? "" : String(value));
/** The named fields on both sides. */
const facts = (fields: [label: string, read: (stored: Stored) => unknown][], before: Stored | null, after: Stored | null): Fact[] =>
  fields.map(([label, read]) => ({ label, before: before ? text(read(before)) : "", after: after ? text(read(after)) : "" }));

const className = (page: SchoolPage, id: unknown) => {
  const found = page.classes.find((schoolClass) => schoolClass.id === id);
  return found ? `${page.t("class.class")} ${classLabel(found)}` : page.t("class.class");
};
const quantities = ({ t }: SchoolPage, stored: Stored) => {
  const held = (stored.quantities ?? {}) as Quantities;
  return FOOD_ITEMS.filter((item) => held[item]).map((item) => `${t(`food.${item}`)} ${held[item]} ${t("meals.kgShort")}`).join(", ");
};
const yesNo = ({ t }: SchoolPage, value: unknown) => (value === true ? t("state.yes") : value === false ? t("state.no") : value);

const READERS: Record<AuditEntry["subject"], Reader> = {
  attendance(page, before, after) {
    const { t, language } = page;
    const one = (after ?? before)!;
    return {
      about: `${className(page, one.classId)}, ${dayLabel(language, text(one.date))}`,
      facts: facts([[t("attendance.present"), (s) => s.present], [t("attendance.absent"), (s) => s.absent], [t("class.enrolled"), (s) => s.enrolled]], before, after),
    };
  },
  day(page, before, after) {
    const { t, language } = page;
    const dish = (stored: Stored | null) => (stored ? (stored.dish === null ? t("state.holiday") : text(stored.dish)) : t("meals.followPlan"));
    return { about: dayLabel(language, text((after ?? before)?.date)), facts: [{ label: t("dishes.one"), before: dish(before), after: dish(after) }] };
  },
  class(page, before, after) {
    const { t } = page;
    const teacher = (stored: Stored) => page.staff.find((member) => member.id === stored.teacherId)?.name;
    const closed = (stored: Stored) => (stored.closedOn ? formatDate(text(stored.closedOn)) : "");
    return {
      about: classLabel((after ?? before) as { grade: number; section: string }),
      facts: facts([[t("class.enrolled"), (s) => s.enrolled], [t("class.section"), (s) => s.section], [t("class.teacher"), teacher], [t("class.closed"), closed]], before, after),
    };
  },
  staff(page, before, after) {
    const { t } = page;
    const fields = ["name", "designation", "subjects", "phone", "responsibilities"] as const;
    return {
      about: text((after ?? before)!.name),
      facts: facts([[t("staff.role"), (s) => t(`staff.${s.role}` as MessageKey)], ...fields.map((name): [string, (s: Stored) => unknown] => [t(`staff.${name}`), (s) => s[name]])], before, after),
    };
  },
  school(page, before, after) {
    const { t } = page;
    const held = (stored: Stored, part: string) => (stored[part] ?? {}) as Stored;
    return {
      about: text((after ?? before)!.name),
      facts: facts(
        [
          [t("school.name"), (s) => s.name],
          ...PROFILE_FIELDS.map((name): [string, (s: Stored) => unknown] => [t(`school.${name}`), (s) => held(s, "profile")[name]]),
          ...FACILITY_NAMES.map((name): [string, (s: Stored) => unknown] => [t(`facility.${name}`), (s) => yesNo(page, held(s, "facilities")[name])]),
        ],
        before,
        after,
      ),
    };
  },
  user: (_page, before, after) => ({ about: text((after ?? before)!.email), facts: [] }),
  stock(page, before, after) {
    const { t } = page;
    const one = (after ?? before)!;
    return {
      about: `${t(stockKindLabel(one.kind as StockEntryKind))}, ${t(`attendance.${text(one.classGroup)}` as MessageKey)}`,
      facts: facts([[t("attendance.date"), (s) => formatDate(text(s.date))], [t("meals.kg"), (s) => quantities(page, s)]], before, after),
    };
  },
  norms(page, before, after) {
    const { t, language } = page;
    const norms = after as unknown as MealNorms & { fromMonth: string };
    const old = before as unknown as MealNorms | null;
    const list = (value: MealNorms | null) => value?.dishes.map((dish) => dish.name) ?? [];
    const added = list(norms).filter((name) => !list(old).includes(name));
    const gone = list(old).filter((name) => !list(norms).includes(name));
    const isChanged = (key: keyof MealNorms) => JSON.stringify(old?.[key]) !== JSON.stringify(norms[key]);
    const grams = FOOD_ITEMS.flatMap((item) => CLASS_GROUP_KEYS.map((group) => ({ label: `${t(`food.${item}`)}, ${t(`attendance.${group}`)}`, before: old ? text(rationOf(old, group, item)) : "", after: text(rationOf(norms, group, item)) })));
    return {
      about: t("menu.fromMonth", { month: monthLabel(language, monthOf(`${norms.fromMonth}-01`)) }),
      facts: [
        { label: t("nav.meals"), before: "", after: isChanged("weekPlans") || isChanged("weekOrder") ? t("activity.changed") : "" },
        { label: t("dishes.new"), before: "", after: added.join(", ") },
        { label: t("activity.dishRemoved"), before: "", after: gone.join(", ") },
        ...(old ? grams : []),
        ...CLASS_GROUP_KEYS.map((group) => ({ label: `${t("meals.costPerPlate")}, ${t(`attendance.${group}`)}`, before: text(old?.costPerPlate[group]), after: text(norms.costPerPlate[group]) })),
        { label: t("meals.cookHonorarium"), before: text(old?.cookHonorarium), after: text(norms.cookHonorarium) },
      ],
    };
  },
};

function entryCard(page: SchoolPage, entry: Entry): HTMLElement {
  const { t, language } = page;
  const before = entry.before as Stored | null;
  const after = entry.after as Stored | null;
  const time = new Date(entry.createdAt).toLocaleTimeString(language === "en" ? "en-IN" : "mr-IN-u-nu-latn", { hour: "2-digit", minute: "2-digit", timeZone: ZONE });
  const isDay = entry.subject === "day";
  const verb = isDay || (before && after) ? "activity.changed" : after ? "activity.added" : "activity.removed";
  let story: Story;
  try {
    story = READERS[entry.subject](page, before, after);
  } catch {
    // An entry from before a field existed still says what and when.
    story = { about: "", facts: [] };
  }
  const lines = story.facts.filter((fact) => fact.before !== fact.after).map(({ label, before: old, after: now }) => {
    const value = !now ? t("activity.cleared", { before: old }) : old ? t("activity.was", { now, before: old }) : now;
    return hint(`${label}: ${value}`);
  });
  return box(
    "activity-entry",
    box("field-head", el("b", undefined, [t(`subject.${entry.subject}`), story.about].filter(Boolean).join(": ")), chip(t(verb), verb === "activity.removed" ? "warn" : "done")),
    ...lines,
    el("p", "muted", `${time}, ${entry.userEmail}`),
  );
}

export const activity: Section = async (page, host) => {
  const { t, language } = page;
  const list = box("activity");
  let lastDay = "";
  let lastId: number | null = null;
  const more = button(t("activity.older"), (self) => void run(self, load));
  async function load() {
    const { entries } = await page.get<{ entries: Entry[] }>(`/activity${lastId ? `?before=${lastId}` : ""}`);
    for (const entry of entries) {
      const day = new Date(entry.createdAt).toLocaleDateString("en-CA", { timeZone: ZONE });
      if (day !== lastDay) list.append(el("h3", "section-title", dayLabel(language, day)));
      list.append(entryCard(page, entry));
      lastDay = day;
      lastId = entry.id;
    }
    // Adding the school is always its first entry.
    more.hidden = !entries.length || entries.some(({ subject, before }) => subject === "school" && !before);
    if (!list.childElementCount) list.append(el("p", "empty", t("state.none")));
  }
  await load();
  host.append(list, more);
};
