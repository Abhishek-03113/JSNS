/** The mid-day meal registers a school files each month, one report per class group. */
import type { CellValue, Report, ReportColumn, ReportRow, ReportSection } from "../../documents/report.ts";
import { CLASS_GROUP_KEYS, type ClassGroupKey } from "../attendance.ts";
import { formatDate, lastDateOf, weekdayOf } from "../calendar.ts";
import { classGroupLabel, weekdayLabel } from "../i18n.ts";
import type { GroupAccount, ItemTotals, MealAccount } from "../meals/accounts.ts";
import { STANDARD_ALLOWANCE } from "../meals/defaultNorms.ts";
import { FOOD_ITEMS, type FoodItem } from "../meals/norms.ts";
import { rupeesInWords } from "../rupees.ts";
import { loadMeals } from "../service.ts";
import { headmasterSignature, monthDetail, schoolDetails, type ReportContext, type ReportDefinition } from "./definition.ts";

interface GroupReport {
  context: ReportContext;
  group: ClassGroupKey;
  account: MealAccount;
  figures: GroupAccount;
}
type GroupBody = Pick<Report, "landscape" | "sections" | "signatures">;

/** Small spices are weighed to the gram, so quantities keep three decimals. */
const KG_DECIMALS = 3;
const HOLIDAY_MARK = "-";

/** A register for each class group the school has. */
function groupReport(title: ReportDefinition["title"], body: (input: GroupReport) => Promise<GroupBody>): ReportDefinition {
  return {
    title,
    category: "meals",
    period: "month",
    async build(context, month) {
      const { t, language } = context;
      const { account, missingEntries } = await loadMeals(context.records, month);
      const inUse = CLASS_GROUP_KEYS.filter((group) => account.groups[group].strength > 0 || account.groups[group].entries.length > 0);
      const groups = inUse.length ? inUse : CLASS_GROUP_KEYS;
      return Promise.all(
        groups.map(async (group) => {
          const report = await body({ context, group, account, figures: account.groups[group] });
          const note: ReportSection[] = missingEntries[group] ? [{ kind: "text", text: t("report.missing", { count: missingEntries[group] }) }] : [];
          return {
            title: `${t(title)} ${groups.length > 1 ? `(${group})` : ""}`.trim(),
            details: [...schoolDetails(context), `${classGroupLabel(language, group)}, ${monthDetail(context, month)}`],
            ...report,
            sections: [...report.sections, ...note],
          };
        }),
      );
    },
  };
}

const receivedDates = (figures: GroupAccount) =>
  figures.entries
    .filter((entry) => entry.kind === "received")
    .map((entry) => formatDate(entry.date))
    .join(", ");
const itemColumns = ({ t }: ReportContext): ReportColumn[] => FOOD_ITEMS.map((item) => ({ label: t(`food.${item}`), width: 8, align: "right", decimals: KG_DECIMALS }));
const itemCells = (totals: ItemTotals): CellValue[] => FOOD_ITEMS.map((item) => totals[item]);
async function cookNames({ records }: ReportContext): Promise<string[]> {
  return (await records.staff()).filter((member) => member.role === "cook").map((member) => member.name);
}
const numberedNames = (names: string[]) => names.map((name, i) => `${i + 1}) ${name}`).join("  ");

export const mealRegister = groupReport("report.mealRegister", async ({ context, group, account, figures }) => {
  const { t, language } = context;
  const allowance = (item: FoodItem) => Math.max(...account.norms.dishes.map((dish) => dish.gramsPerChild[group][item] ?? 0)) || (account.norms.allowance?.[group][item] ?? STANDARD_ALLOWANCE[group][item] ?? 0);
  const stockRow = (label: string, totals: ItemTotals, isTotal = false): ReportRow => ({ cells: ["", "", "", "", label, ...itemCells(totals), null], isTotal });
  return {
    landscape: true,
    sections: [
      { kind: "text", text: t("report.inForceFrom", { date: formatDate(account.norms.effectiveFrom) }) },
      {
        kind: "table",
        columns: [
          { label: t("attendance.date"), width: 11 },
          { label: t("attendance.day"), width: 9 },
          { label: t("class.enrolled"), width: 5, align: "right" },
          { label: t("attendance.present"), width: 5, align: "right" },
          { label: t("meals.dish"), width: 20 },
          ...itemColumns(context),
          { label: t("meals.cost"), width: 9, align: "right", decimals: 2 },
        ],
        rows: [
          { cells: ["", "", "", "", t("report.allowance"), ...FOOD_ITEMS.map((item) => String(allowance(item))), account.norms.costPerPlate[group]] },
          stockRow(t("meals.opening"), figures.opening),
          stockRow(t("meals.received"), figures.received),
          stockRow(t("meals.purchased"), figures.purchased),
          stockRow(t("meals.spoiled"), figures.spoiled),
          stockRow(t("meals.available"), figures.available, true),
          ...account.days.map((day, i): ReportRow => {
            const { present, used, cost } = figures.days[i]!;
            const weekday = weekdayLabel(language, weekdayOf(day.date));
            if (!used) return { cells: [formatDate(day.date), weekday, HOLIDAY_MARK, HOLIDAY_MARK, t("state.holiday"), ...FOOD_ITEMS.map(() => HOLIDAY_MARK), HOLIDAY_MARK] };
            const figuresOfDay = present === null ? [...FOOD_ITEMS.map(() => null), null] : [...itemCells(used), cost];
            return { cells: [formatDate(day.date), weekday, figures.strength, present, day.dish, ...figuresOfDay] };
          }),
          { cells: ["", "", "", figures.plates, t("report.totalBeneficiaries"), ...itemCells(figures.used), figures.cost], isTotal: true },
          stockRow(t("report.monthEnd"), figures.closing, true),
        ],
      },
    ],
    signatures: [await headmasterSignature(context)],
  };
});

export const riceBook = groupReport("report.riceBook", async ({ context, account, figures }) => {
  const { t, language } = context;
  const kg = (label: string): ReportColumn => ({ label, width: 12, align: "right", decimals: KG_DECIMALS });
  return {
    landscape: false,
    sections: [
      {
        kind: "table",
        columns: [
          { label: t("report.serial"), width: 7, align: "center" },
          { label: t("attendance.date"), width: 12 },
          { label: t("attendance.day"), width: 11 },
          { label: t("class.enrolled"), width: 7, align: "right" },
          kg(t("meals.opening")),
          kg(t("report.riceReceived")),
          kg(t("meals.available")),
          { label: t("meals.plates"), width: 9, align: "right" },
          kg(t("report.riceIssued")),
          kg(t("report.riceBalance")),
          { label: t("report.signature"), width: 11 },
        ],
        rows: [
          ...account.days.map((day, i): ReportRow => {
            const { present, riceBook: book } = figures.days[i]!;
            const isHoliday = day.dish === null;
            return {
              cells: [i + 1, formatDate(day.date), weekdayLabel(language, weekdayOf(day.date)), isHoliday ? HOLIDAY_MARK : figures.strength, book.opening, book.received, book.opening + book.received, isHoliday ? HOLIDAY_MARK : present, book.issued, book.balance, ""],
            };
          }),
          {
            cells: ["", t("attendance.total"), "", figures.strength, figures.opening.rice, figures.received.rice + figures.purchased.rice, figures.opening.rice + figures.received.rice + figures.purchased.rice, figures.plates, figures.used.rice + figures.spoiled.rice, figures.closing.rice, ""],
            isTotal: true,
          },
        ],
      },
    ],
    signatures: [await headmasterSignature(context)],
  };
});

export const mealSummary = groupReport("report.mealSummary", async ({ context, account, figures }) => {
  const { t } = context;
  const cooks = await cookNames(context);
  const line = (label: string, totals: ItemTotals, isTotal = false): ReportRow => ({ cells: [label, ...itemCells(totals), ""], isTotal });
  return {
    landscape: true,
    sections: [
      {
        kind: "facts",
        facts: [
          { label: t("class.enrolled"), value: figures.strength },
          { label: t("meals.workingDays"), value: account.workingDays },
          { label: t("meals.cookedDays"), value: figures.cookedDays },
          { label: t("meals.plates"), value: figures.plates },
          { label: t("meals.cost"), value: figures.cost },
          { label: t("report.receivedOn"), value: receivedDates(figures) },
        ],
      },
      {
        kind: "table",
        columns: [{ label: t("report.details"), width: 22 }, ...itemColumns(context), { label: t("report.remarks"), width: 9 }],
        rows: [
          line(t("meals.opening"), figures.opening),
          line(t("meals.received"), figures.received),
          line(t("meals.purchased"), figures.purchased),
          line(t("meals.spoiled"), figures.spoiled),
          line(t("meals.available"), figures.available, true),
          line(t("meals.used"), figures.used),
          line(t("meals.closing"), figures.closing, true),
        ],
      },
      { kind: "text", text: `${t("report.cooks")}: ${cooks.length}  ${numberedNames(cooks)}` },
      { kind: "text", text: t("report.weightsInKg") },
    ],
    signatures: [await headmasterSignature(context)],
  };
});

export const formB = groupReport("report.formB", async ({ context, group, account, figures }) => {
  const { t } = context;
  const cooks = await cookNames(context);
  const cookPay = Math.round(cooks.length * account.norms.cookHonorarium);
  const kg = (label: string): ReportColumn => ({ label, width: 13, align: "right", decimals: KG_DECIMALS });
  return {
    landscape: false,
    sections: [
      {
        kind: "facts",
        facts: [
          { label: t("class.enrolled"), value: figures.strength },
          { label: t("meals.workingDays"), value: account.workingDays },
          { label: t("meals.plates"), value: figures.plates },
          { label: t("meals.cookedDays"), value: figures.cookedDays },
          { label: t("report.receivedOn"), value: receivedDates(figures) },
        ],
      },
      {
        kind: "table",
        columns: [
          { label: t("report.serial"), width: 7, align: "center" },
          { label: t("meals.item"), width: 15 },
          kg(t("report.openingColumn")),
          kg(t("report.receivedColumn")),
          kg(t("report.purchasedColumn")),
          kg(t("report.totalColumn")),
          kg(t("report.usedColumn")),
          kg(t("report.spoiledColumn")),
          kg(t("report.closingColumn")),
          kg(t("report.requestedColumn")),
          { label: t("report.remarks"), width: 9 },
        ],
        rows: FOOD_ITEMS.map((item, i) => {
          const { opening, received, purchased, used, spoiled, closing, requested } = figures;
          const total = opening[item] + received[item] + purchased[item];
          return { cells: [i + 1, t(`food.${item}`), opening[item], received[item], purchased[item], total, used[item], spoiled[item], closing[item], requested[item], ""] };
        }),
      },
      { kind: "text", text: t("report.stockAdvice") },
      {
        kind: "facts",
        facts: [
          { label: t("report.monthPlates"), value: figures.plates },
          { label: t("report.costRate"), value: account.norms.costPerPlate[group] },
          { label: t("report.fuelGrant"), value: figures.cost },
          { label: t("report.inWords"), value: rupeesInWords(figures.cost) },
          { label: t("report.cookPay"), value: cookPay },
          { label: t("report.inWords"), value: rupeesInWords(cookPay) },
        ],
      },
      { kind: "text", text: numberedNames(cooks) },
      { kind: "text", text: t("report.certificate") },
    ],
    signatures: [`${t("attendance.date")}: ${formatDate(lastDateOf(account.month))}`, await headmasterSignature(context)],
  };
});

/** One book for the whole school, left blank for the taster to write in. */
export const tasteRegister: ReportDefinition = {
  title: "report.tasteRegister",
  category: "meals",
  period: "month",
  async build(context, month) {
    const { t, language } = context;
    const { account } = await loadMeals(context.records, month);
    const dishes = new Map(account.norms.dishes.map((dish) => [dish.name, dish]));
    return [
      {
        title: t("report.tasteRegister"),
        details: [...schoolDetails(context), monthDetail(context, month)],
        landscape: false,
        sections: [
          {
            kind: "table",
            columns: [
              { label: t("attendance.date"), width: 12 },
              { label: t("attendance.day"), width: 11 },
              { label: t("meals.dish"), width: 26 },
              { label: t("report.sideDish"), width: 26 },
              { label: t("report.taster"), width: 22 },
              { label: t("report.taste"), width: 12 },
              { label: t("report.signature"), width: 14 },
            ],
            rows: account.days.map((day) => {
              const dish = day.dish === null ? undefined : dishes.get(day.dish);
              const sides = [dish?.kheer, dish?.sprouts.replace(/\s*\n\s*/g, " ")].filter(Boolean).join(", ");
              return { cells: [formatDate(day.date), weekdayLabel(language, weekdayOf(day.date)), day.dish ?? t("state.holiday"), sides, "", "", ""] };
            }),
          },
        ],
        signatures: [await headmasterSignature(context)],
      },
    ];
  },
};
