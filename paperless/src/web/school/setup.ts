/* Adding a school: its name, its classes, then what was filled in and what only the school knows. */
import { CLASS_GROUP_KEYS, classGroupOf, MAX_GRADE, type ClassGroupKey } from "../../school/attendance.ts";
import { addMonths, firstDateOf, formatDate, monthOf, today } from "../../school/calendar.ts";
import { DEFAULT_NORMS } from "../../school/meals/defaultNorms.ts";
import { FOOD_ITEMS } from "../../school/meals/norms.ts";
import { monthLabel, type Translate } from "../../school/i18n.ts";
import { api, el, ICON } from "../lib/ui.ts";
import { createForm } from "./form.ts";
import { button, errorText, labelled, panel, selectInput, table, type SchoolPage } from "./page.ts";

function frame(t: Translate, step: number, title: string, hint: string): HTMLElement {
  const box = el("div", "setup");
  const head = el("div");
  head.append(el("p", "hint", t("setup.step", { step })), el("h1", "page-title", title), el("p", "hint", hint));
  box.append(head);
  return box;
}

export function nameStep(t: Translate, onAdded: (id: string) => Promise<void>): HTMLElement {
  const box = frame(t, 1, t("setup.nameTitle"), t("setup.nameHint"));
  box.append(
    createForm({
      fields: [{ name: "name", label: t("school.name"), kind: "text", isRequired: true }],
      t,
      submitLabel: t("action.continue"),
      async onSubmit(entered) {
        const { school } = await api<{ school: { id: string } }>("POST", "/api/schools", entered);
        await onAdded(school.id);
      },
    }),
  );
  return box;
}

/** Kept while the page is drawn again, such as in the other language. */
const typed = new Map<number, string>();
const range = { from: 1, to: 8 };

export function classesStep(page: SchoolPage, onDone: () => Promise<void>): HTMLElement {
  const { t } = page;
  const box = frame(t, 2, t("setup.classesTitle"), t("setup.classesHint"));
  const grades = Array.from({ length: MAX_GRADE }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
  const fields = el("div", "setup-classes");
  const total = el("span");
  total.setAttribute("role", "status");
  const problem = el("span", "note");
  problem.setAttribute("role", "alert");

  const entered = () =>
    Array.from({ length: range.to - range.from + 1 }, (_, i) => range.from + i)
      .map((grade) => ({ grade, enrolled: Number(typed.get(grade) || 0) }))
      .filter(({ enrolled }) => enrolled > 0);
  const next = button(
    t("action.continue"),
    async () => {
      next.disabled = true;
      next.textContent = t("action.saving");
      try {
        await page.send("POST", "/classes/batch", { classes: entered().map((schoolClass) => ({ ...schoolClass, section: "" })) });
        await onDone();
      } catch (error) {
        problem.textContent = errorText(error, t);
        next.textContent = t("action.continue");
        update();
      }
    },
    "btn btn-primary",
  );
  const update = () => {
    const classes = entered();
    total.textContent = t("setup.total", { students: classes.reduce((sum, { enrolled }) => sum + enrolled, 0), classes: classes.length });
    next.disabled = !classes.length || classes.some(({ enrolled }) => !Number.isInteger(enrolled));
  };
  const draw = () => {
    fields.replaceChildren();
    for (let grade = range.from; grade <= range.to; grade++) {
      const input = el("input", "input");
      Object.assign(input, { type: "number", inputMode: "numeric", min: "0", value: typed.get(grade) ?? "" });
      input.oninput = () => {
        typed.set(grade, input.value);
        problem.textContent = "";
        update();
      };
      const field = el("label", "field", `${t("class.class")} ${grade}`);
      field.append(input);
      fields.append(field);
    }
    update();
  };
  const first = selectInput(grades, String(range.from), (value) => {
    range.from = Number(value);
    if (range.to < range.from) last.value = String((range.to = range.from));
    draw();
  });
  const last = selectInput(grades, String(range.to), (value) => {
    range.to = Number(value);
    if (range.from > range.to) first.value = String((range.from = range.to));
    draw();
  });
  for (const select of [first, last]) select.classList.add("ready");
  const filters = el("div", "filters");
  filters.append(labelled(t("setup.fromClass"), first), labelled(t("setup.toClass"), last));
  const foot = el("div", "row");
  foot.append(next, total, problem);
  draw();
  box.append(filters, fields, foot, el("p", "hint", t("setup.sectionsLater")));
  return box;
}

/** Kept while the page is drawn again, such as in the other language. By class group and item. */
const typedStock = new Map<string, string>();

/** Last month's balance, the one stock figure the app can't work out. */
export function stockStep(page: SchoolPage, onDone: (isFilled: boolean) => Promise<void>): HTMLElement {
  const { t, language } = page;
  const month = monthOf(today());
  const box = frame(t, 3, t("setup.stockTitle"), t("setup.stockHint", { month: monthLabel(language, addMonths(month, -1)) }));
  const groups = CLASS_GROUP_KEYS.filter((group) => page.classes.some(({ grade }) => classGroupOf(grade) === group));
  const problem = el("span", "note");
  problem.setAttribute("role", "alert");
  const enteredFor = (group: ClassGroupKey) => Object.fromEntries(FOOD_ITEMS.flatMap((item) => (typedStock.get(`${group} ${item}`) ? [[item, Number(typedStock.get(`${group} ${item}`))]] : [])));
  const update = () => (save.disabled = !groups.some((group) => Object.keys(enteredFor(group)).length));
  const save = button(
    t("action.save"),
    async () => {
      save.disabled = true;
      save.textContent = t("action.saving");
      try {
        for (const group of groups) {
          const quantities = enteredFor(group);
          if (!Object.keys(quantities).length) continue;
          await page.send("POST", "/meals/stock", { kind: "opening", classGroup: group, date: firstDateOf(month), quantities });
          // If the other class group fails, this one isn't sent again.
          for (const item of FOOD_ITEMS) typedStock.delete(`${group} ${item}`);
        }
        await onDone(true);
      } catch (error) {
        problem.textContent = errorText(error, t);
        save.textContent = t("action.save");
        update();
      }
    },
    "btn btn-primary",
  );
  const input = (group: ClassGroupKey, item: (typeof FOOD_ITEMS)[number]) => {
    const key = `${group} ${item}`;
    const control = el("input", "input count");
    Object.assign(control, { type: "number", inputMode: "decimal", min: "0", step: "any", value: typedStock.get(key) ?? "" });
    control.setAttribute("aria-label", `${t(`food.${item}`)}, ${t(`attendance.${group}`)}, ${t("meals.kg")}`);
    control.oninput = () => {
      typedStock.set(key, control.value);
      problem.textContent = "";
      update();
    };
    return control;
  };
  const sheet = table(
    [{ label: t("meals.item") }, ...groups.map((group) => ({ label: `${t(`attendance.${group}`)}, ${t("meals.kgShort")}`, isFill: true }))],
    FOOD_ITEMS.map((item) => ({ cells: [t(`food.${item}`), ...groups.map((group) => input(group, item))] })),
  );
  update();
  const foot = el("div", "row");
  foot.append(save, button(t("setup.skip"), () => void onDone(false)), problem);
  box.append(sheet, el("p", "hint", t("stock.leaveEmpty")), foot);
  return box;
}

export function readyStep(page: SchoolPage, isStockFilled: boolean, onTour: () => void, onSkip: () => void): HTMLElement {
  const { t } = page;
  const box = frame(t, 4, t("setup.readyTitle", { school: page.school.name }), t("setup.readyHint"));
  const item = (title: string, hint: string, isDone: boolean) => {
    const row = el("div", "setup-item");
    if (isDone) row.innerHTML = ICON.tick;
    const text = el("div");
    text.append(el("b", undefined, title), el("span", "hint", hint));
    row.append(text);
    return row;
  };
  const filled = panel(t("setup.filled"));
  filled.append(
    item(t("setup.total", { students: page.classes.reduce((sum, { enrolled }) => sum + enrolled, 0), classes: page.classes.length }), t("setup.filledClasses"), true),
    ...(isStockFilled ? [item(t("setup.filledStock"), t("setup.filledStockHint"), true)] : []),
    item(t("setup.filledMenu", { count: DEFAULT_NORMS.dishes.length }), t("setup.filledMenuHint"), true),
    item(t("setup.filledNorms"), t("setup.filledNormsHint", { date: formatDate(DEFAULT_NORMS.effectiveFrom) }), true),
    item(t("setup.filledHolidays"), t("setup.filledHolidaysHint"), true),
    item(t("setup.filledReports"), t("setup.filledReportsHint"), true),
  );
  const yours = panel(t("setup.onlyYou"));
  yours.append(
    item(t("report.attendanceGroup"), t("setup.onlyAttendanceHint"), false),
    ...(isStockFilled ? [] : [item(t("setup.onlyStock"), t("setup.onlyStockHint"), false)]),
    item(t("setup.onlyDeliveries"), t("setup.onlyDeliveriesHint"), false),
    item(t("setup.onlyDetails"), t("setup.onlyDetailsHint"), false),
  );
  const pair = el("div", "setup-pair");
  pair.append(filled, yours);
  const foot = el("div", "row");
  foot.append(button(t("setup.startTour"), onTour, "btn btn-primary"), button(t("setup.skipTour"), onSkip));
  box.append(pair, foot);
  return box;
}
