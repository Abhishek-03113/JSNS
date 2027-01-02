/* Adding a school: its name, its classes, the stock that remains, then what was filled in and what only the school knows. */
import { CLASS_GROUP_KEYS, classGroupOf, MAX_GRADE, type ClassGroupKey } from "../../school/attendance.ts";
import { addMonths, firstDateOf, formatDate, monthOf, today } from "../../school/calendar.ts";
import { monthLabel } from "../../school/i18n.ts";
import { DEFAULT_NORMS } from "../../school/meals/defaultNorms.ts";
import { FOOD_ITEMS, type FoodItem, type Quantities } from "../../school/meals/norms.ts";
import { api } from "../lib/api.ts";
import { DraftStore } from "../lib/drafts.ts";
import { words } from "../lib/language.ts";
import { button } from "../ui/button.ts";
import { box, el, nest, row, type Content } from "../ui/dom.ts";
import { labelled, numberInput, selectInput } from "../ui/field.ts";
import { createForm } from "../ui/form.ts";
import { tick } from "../ui/icons.ts";
import { hint, panel } from "../ui/layout.ts";
import { saveBar } from "../ui/save.ts";
import { moveByKeys, table } from "../ui/table.ts";
import type { SchoolPage } from "./page.ts";
import { offerTips } from "./tip.ts";

/** The steps after the name. The last one says whether the stock was filled. */
export type SetupStep = "classes" | "stock" | "ready" | "readyWithStock";
type GoTo = (step: SetupStep | null) => Promise<void>;

function frame(step: number, title: string, explanation: string, ...content: Content[]): HTMLElement {
  return box("setup", box("", hint(words()("setup.step", { step })), el("h1", "page-title", title), hint(explanation)), ...content);
}

export function startSetup(host: HTMLElement, onAdded: (id: string) => Promise<void>) {
  const t = words();
  const form = createForm({
    draftKey: "newSchool",
    fields: [{ name: "name", label: t("school.name"), kind: "text", isRequired: true }],
    submitLabel: t("action.continue"),
    async onSubmit(entered, id) {
      const { school } = await api<{ school: { id: string } }>("POST", "/api/schools", { ...entered, id });
      offerTips(school.id);
      await onAdded(school.id);
    },
  });
  host.append(frame(1, t("setup.nameTitle"), t("setup.nameHint"), form));
}

export function setupStep(page: SchoolPage, host: HTMLElement, step: SetupStep, goTo: GoTo) {
  if (step === "classes") host.append(classesStep(page, goTo));
  else if (step === "stock") host.append(stockStep(page, goTo));
  else host.append(readyStep(page, step === "readyWithStock", goTo));
}

/** The step is left once this is saved, so nothing can be typed meanwhile. */
async function whileLocked(controls: Iterable<HTMLInputElement | HTMLSelectElement>, save: () => Promise<void>) {
  const locked = [...controls];
  for (const control of locked) control.disabled = true;
  try {
    await save();
  } finally {
    for (const control of locked) control.disabled = false;
  }
}

interface ClassesDraft {
  from: number;
  to: number;
  /** As typed, by grade. */
  enrolled: Record<number, string>;
  /** Of the classes to add, by grade. Trying again sends the same ones. */
  ids: Record<number, string>;
}
const classDrafts = new DraftStore<ClassesDraft>("setupClasses");

function classesStep(page: SchoolPage, goTo: GoTo): HTMLElement {
  const { t, school } = page;
  const draft = classDrafts.get(school.id) ?? { from: 1, to: 8, enrolled: {}, ids: {} };
  const grades = Array.from({ length: MAX_GRADE }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
  const fields = box("setup-classes");

  const entered = () =>
    Array.from({ length: draft.to - draft.from + 1 }, (_, i) => draft.from + i)
      .map((grade) => ({ id: (draft.ids[grade] ??= crypto.randomUUID()), grade, section: "", enrolled: Number(draft.enrolled[grade] || 0) }))
      .filter(({ enrolled }) => enrolled > 0);
  const bar = saveBar({
    label: t("action.continue"),
    async onSave() {
      await whileLocked([first, last, ...fields.querySelectorAll("input")], () => page.send("POST", "/classes/batch", { classes: entered() }));
      classDrafts.delete(school.id);
      await goTo("stock");
    },
  });
  const update = () => {
    const classes = entered();
    const note = t("setup.total", { students: classes.reduce((sum, { enrolled }) => sum + enrolled, 0), classes: classes.length });
    bar.update({ isDirty: classes.length > 0, isBlocked: classes.some(({ enrolled }) => !Number.isInteger(enrolled)), note });
  };
  const changed = () => {
    classDrafts.set(school.id, draft);
    update();
  };
  const draw = () => {
    fields.replaceChildren();
    for (let grade = draft.from; grade <= draft.to; grade++) {
      const input = numberInput(draft.enrolled[grade] ?? "", (value) => {
        draft.enrolled[grade] = value;
        changed();
      }, { isWhole: true, key: `grade ${grade}` });
      input.classList.remove("count");
      fields.append(nest(el("label", "field", `${t("class.class")} ${grade}`), input));
    }
    update();
  };
  const first = selectInput(grades, String(draft.from), (value) => {
    draft.from = Number(value);
    if (draft.to < draft.from) last.value = String((draft.to = draft.from));
    changed();
    draw();
  }, { isReady: true });
  const last = selectInput(grades, String(draft.to), (value) => {
    draft.to = Number(value);
    if (draft.from > draft.to) first.value = String((draft.from = draft.to));
    changed();
    draw();
  }, { isReady: true });
  draw();
  const range = box("filters", labelled(t("setup.fromClass"), first), labelled(t("setup.toClass"), last));
  return frame(2, t("setup.classesTitle"), t("setup.classesHint"), range, fields, hint(t("setup.sectionsLater")), bar.element);
}

/** As typed, by class group and item, with the id of each group's entry. */
const stockDrafts = new DraftStore<Record<string, string>>("setupStock");

/** What remained last month, the one stock figure the app can't work out. */
function stockStep(page: SchoolPage, goTo: GoTo): HTMLElement {
  const { t, language, school } = page;
  const month = monthOf(today());
  const typed = stockDrafts.get(school.id) ?? {};
  const groups = CLASS_GROUP_KEYS.filter((group) => page.classes.some(({ grade }) => classGroupOf(grade) === group));
  const keyOf = (group: ClassGroupKey, item: FoodItem) => `${group} ${item}`;
  const idKeyOf = (group: ClassGroupKey) => `${group} id`;
  const enteredFor = (group: ClassGroupKey): Quantities => Object.fromEntries(FOOD_ITEMS.filter((item) => typed[keyOf(group, item)]).map((item) => [item, Number(typed[keyOf(group, item)])]));

  const bar = saveBar({
    label: t("action.save"),
    after: [button(t("setup.skip"), () => void goTo("ready"))],
    async onSave() {
      for (const group of groups) {
        const quantities = enteredFor(group);
        if (!Object.keys(quantities).length) continue;
        typed[idKeyOf(group)] ??= crypto.randomUUID();
        stockDrafts.set(school.id, typed);
        const entry = { id: typed[idKeyOf(group)], kind: "opening", classGroup: group, date: firstDateOf(month), quantities };
        await whileLocked(sheet.querySelectorAll("input"), () => page.send("POST", "/meals/stock", entry));
        // If the other class group fails, this one isn't sent again.
        for (const item of FOOD_ITEMS) delete typed[keyOf(group, item)];
        stockDrafts.set(school.id, typed);
      }
      stockDrafts.delete(school.id);
      await goTo("readyWithStock");
    },
  });
  const update = () => bar.update({ isDirty: groups.some((group) => Object.keys(enteredFor(group)).length), note: t("stock.leaveEmpty") });
  const input = (group: ClassGroupKey, item: FoodItem) =>
    numberInput(typed[keyOf(group, item)] ?? "", (value) => {
      typed[keyOf(group, item)] = value;
      stockDrafts.set(school.id, typed);
      update();
    }, { key: keyOf(group, item), describe: `${t(`food.${item}`)}, ${t(`attendance.${group}`)}, ${t("meals.kg")}` });
  const sheet = table(
    [{ label: t("stock.item") }, ...groups.map((group) => ({ label: `${t(`attendance.${group}`)}, ${t("meals.kgShort")}`, isFill: true }))],
    FOOD_ITEMS.map((item) => ({ cells: [t(`food.${item}`), ...groups.map((group) => input(group, item))] })),
  );
  moveByKeys(sheet, () => bar.element.querySelector<HTMLElement>("button:not([disabled])"));
  update();
  return frame(3, t("setup.stockTitle"), t("setup.stockHint", { month: monthLabel(language, addMonths(month, -1)) }), sheet, bar.element);
}

function readyStep(page: SchoolPage, isStockFilled: boolean, goTo: GoTo): HTMLElement {
  const { t, classes, school } = page;
  const item = (title: string, explanation: string, isDone: boolean) => box("setup-item", isDone && tick(true), box("", el("b", undefined, title), el("span", "hint", explanation)));
  const total = t("setup.total", { students: classes.reduce((sum, { enrolled }) => sum + enrolled, 0), classes: classes.length });
  const filled = panel(
    t("setup.filled"),
    item(total, t("setup.filledClasses"), true),
    isStockFilled && item(t("setup.filledStock"), t("setup.filledStockHint"), true),
    item(t("setup.filledMenu", { count: DEFAULT_NORMS.dishes.length }), t("setup.filledMenuHint"), true),
    item(t("setup.filledNorms"), t("setup.filledNormsHint", { date: formatDate(DEFAULT_NORMS.effectiveFrom) }), true),
    item(t("setup.filledHolidays"), t("setup.filledHolidaysHint"), true),
    item(t("setup.filledReports"), t("setup.filledReportsHint"), true),
  );
  const yours = panel(
    t("setup.onlyYou"),
    item(t("report.attendanceGroup"), t("setup.onlyAttendanceHint"), false),
    !isStockFilled && item(t("setup.onlyStock"), t("setup.onlyStockHint"), false),
    item(t("setup.onlyDeliveries"), t("setup.onlyDeliveriesHint"), false),
    item(t("setup.onlyDetails"), t("setup.onlyDetailsHint"), false),
  );
  return frame(4, t("setup.readyTitle", { school: school.name }), t("setup.readyHint"), box("setup-pair", filled, yours), row(button(t("setup.start"), () => void goTo(null), { variant: "primary" })));
}
