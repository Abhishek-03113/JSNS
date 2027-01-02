import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { attendancePercent, summariseDays, totalPeriod, type AttendanceRecord, type SchoolClass } from "../src/school/attendance.ts";
import { academicYearOf, datesOfMonth, monthsOfYear } from "../src/school/calendar.ts";
import { mealAccount, type MealRecords, type StockEntry } from "../src/school/meals/accounts.ts";
import { hasMessage } from "../src/school/i18n.ts";
import { DEFAULT_NORMS } from "../src/school/meals/defaultNorms.ts";
import { plannedDish, weekOfMonth, type MealNorms } from "../src/school/meals/norms.ts";
import { carryForward } from "../src/school/service.ts";
import { rupeesInWords } from "../src/school/rupees.ts";
// What the school's own workbook worked out for the month described in workbookMonth().
import WORKBOOK from "./fixtures/meal-workbook-figures.json";

describe("meal accounts match the school's workbook", () => {
  const SPECIAL = "विशेष भात";
  const norms: MealNorms = {
    ...DEFAULT_NORMS,
    dishes: [...DEFAULT_NORMS.dishes, { name: SPECIAL, kheer: "", sprouts: "", gramsPerChild: { "1-5": { rice: 110, turDal: 25, oil: 4 }, "6-8": { rice: 160, turDal: 35, oil: 6 } } }],
  };

  /** A month with a holiday on the 23rd, a dish off the plan on the 24th and no attendance on the 15th. */
  function workbookMonth(month: string): MealRecords {
    const dayOf = (date: string) => Number(date.slice(8));
    const dishChangeOn = (date: string) => (dayOf(date) === 23 ? null : dayOf(date) === 24 ? SPECIAL : undefined);
    const isHoliday = (date: string) => (dishChangeOn(date) === undefined ? plannedDish(norms, date) : dishChangeOn(date)) === null;
    const spoiledOn = month === "2026-12" ? "06" : "09";
    const stockEntries = (["1-5", "6-8"] as const).flatMap((classGroup): StockEntry[] => [
      { classGroup, kind: "opening", date: `${month}-01`, quantities: { rice: 120.5, matki: 10, oil: 3, jeera: 0.25 } },
      { classGroup, kind: "received", date: `${month}-05`, quantities: { rice: 300, moong: 20.5, oil: 12 } },
      { classGroup, kind: "purchased", date: `${month}-05`, quantities: { rice: 10, salt: 4 } },
      { classGroup, kind: "spoiled", date: `${month}-${spoiledOn}`, quantities: { rice: 2.5, moong: 1 } },
    ]);
    return {
      firstMonth: month,
      stockEntries,
      normsFor: () => norms,
      dishChangeOn,
      presentOn: (date, group) => (isHoliday(date) || dayOf(date) === 15 ? null : group === "1-5" ? 100 + (dayOf(date) % 20) : 30 + (dayOf(date) % 5)),
      strengthIn: (_, group) => (group === "1-5" ? 122 : 35),
    };
  }

  for (const [month, expected] of Object.entries(WORKBOOK)) {
    const account = mealAccount(workbookMonth(month), month);
    test(`${month}: the menu follows the plan`, () => {
      expect(account.days.map((day) => day.plannedDish ?? "सुट्टी")).toEqual(expected.plan);
    });
    for (const group of ["1-5", "6-8"] as const) {
      test(`${month}, classes ${group}: use, stock and cost`, () => {
        const figures = account.groups[group];
        const workbook = expected.groups[group];
        expect({
          strength: figures.strength,
          workingDays: account.workingDays,
          cookedDays: figures.cookedDays,
          plates: figures.plates,
          cost: figures.cost,
          available: figures.available,
          used: figures.used,
          closing: figures.closing,
          dailyRiceUse: figures.days.map((day) => day.used?.rice ?? null),
          dailyCost: figures.days.map((day) => day.cost),
          riceBalance: figures.days.map((day) => day.riceBook.balance),
          costInWords: rupeesInWords(figures.cost),
          cookPay: 2 * account.norms.cookHonorarium,
        }).toEqual(workbook);
      });
    }
  }
});

describe("meal accounts beyond the workbook", () => {
  const rice = (date: string, kind: StockEntry["kind"], quantity: number): StockEntry => ({ date, kind, classGroup: "1-5", quantities: { rice: quantity } });
  const records = (stockEntries: StockEntry[]): MealRecords => ({
    firstMonth: "2026-11",
    stockEntries,
    normsFor: () => DEFAULT_NORMS,
    dishChangeOn: () => undefined,
    presentOn: (date, group) => (date === "2026-11-02" && group === "1-5" ? 50 : null),
    strengthIn: () => 60,
  });

  test("several deliveries in a month add up, and the balance carries into the next months", () => {
    const entries = [rice("2026-11-03", "received", 20), rice("2026-11-20", "received", 30)];
    expect(mealAccount(records(entries), "2026-11").groups["1-5"].closing.rice).toBe(45); // 50 kg in, 50 children × 100 g out
    expect(mealAccount(records(entries), "2027-01").groups["1-5"].opening.rice).toBe(45);
    expect(mealAccount(records(entries), "2027-01").groups["6-8"].opening.rice).toBe(0);
  });

  test("a counted opening balance replaces the one carried forward", () => {
    const entries = [rice("2026-11-03", "received", 50), rice("2026-12-01", "opening", 40)];
    expect(mealAccount(records(entries), "2026-12").groups["1-5"].opening.rice).toBe(40);
  });

  test("a request for next month doesn't change the stock", () => {
    const { requested, closing } = mealAccount(records([rice("2026-11-01", "opening", 10), rice("2026-11-01", "requested", 200)]), "2026-11").groups["1-5"];
    expect([requested.rice, closing.rice]).toEqual([200, 5]);
  });
});

describe("menu weeks", () => {
  test("a new week starts every Sunday", () => {
    expect(["2026-12-05", "2026-12-06", "2026-12-07", "2026-12-31"].map(weekOfMonth)).toEqual([1, 2, 2, 5]);
    expect(["2026-11-01", "2026-11-07", "2026-11-08"].map(weekOfMonth)).toEqual([1, 1, 2]); // the 1st is a Sunday
  });

  test("each week follows the menu chosen for it", () => {
    const plan = (dish: string) => Array<string>(6).fill(dish);
    const norms: MealNorms = { ...DEFAULT_NORMS, weekPlans: [plan("A"), plan("B"), plan("C")], weekOrder: [0, 1, 2, 2, 0, 1] };
    // Fridays of January 2027, which starts on one, and its sixth week, a lone Sunday.
    expect(["2027-01-01", "2027-01-08", "2027-01-15", "2027-01-22", "2027-01-29", "2027-01-31"].map((date) => plannedDish(norms, date))).toEqual(["A", "B", "C", "C", "A", null]);
  });

  test("a change reaches later months without undoing their own", () => {
    const own = { ...DEFAULT_NORMS, cookHonorarium: 3000, dishes: DEFAULT_NORMS.dishes.slice(0, 9), weekPlans: [DEFAULT_NORMS.weekPlans[0]!], weekOrder: [0, 0, 0, 0, 0, 0] };
    const cheaper = { ...DEFAULT_NORMS, costPerPlate: { "1-5": 1, "6-8": 2 } };
    expect(carryForward(DEFAULT_NORMS, cheaper, own)).toEqual({ ...own, costPerPlate: { "1-5": 1, "6-8": 2 } });
    // The menu brings along the dish the later month didn't have.
    const swapped = { ...DEFAULT_NORMS, weekOrder: [1, 0, 1, 0, 1, 0] };
    const later = carryForward(DEFAULT_NORMS, swapped, own);
    expect([later.weekOrder, later.cookHonorarium, later.dishes.length]).toEqual([[1, 0, 1, 0, 1, 0], 3000, 10]);
  });
});

test("every message a page names exists", async () => {
  const web = join(import.meta.dir, "../src/web");
  const pages = await Promise.all([...new Bun.Glob("*.html").scanSync(web)].map((name) => Bun.file(join(web, name)).text()));
  const keys = pages.flatMap((html) => [...html.matchAll(/data-message="([^"]+)"/g)].map((match) => match[1]!));
  expect(keys.length).toBeGreaterThan(10);
  expect(keys.filter((key) => !hasMessage(key))).toEqual([]);
});

describe("rupees in words", () => {
  test.each([
    [0, ""],
    [1, "Rupee One Only"],
    [5000, "Rupees Five Thousand Only"],
    [123456, "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six Only"],
    [20000015, "Rupees Two Crore Fifteen Only"],
  ])("%p", (amount, words) => expect(rupeesInWords(amount)).toBe(words));
});

describe("attendance totals", () => {
  const schoolClass = (id: string, grade: number, section: string, enrolled: number, closedOn: string | null = null): SchoolClass => ({ id, grade, section, enrolled, closedOn });
  const classes = [schoolClass("1A", 1, "A", 30), schoolClass("1B", 1, "B", 20), schoolClass("5", 5, "", 25), schoolClass("6", 6, "", 40), schoolClass("9", 9, "", 10)];
  const mark = (classId: string, date: string, present: number, absent: number): AttendanceRecord => ({ classId, date, present, absent, enrolled: present + absent });
  const summarise = (records: AttendanceRecord[], dates: string[], today = "2026-12-31", list = classes) =>
    summariseDays({ classes: list, records, dates, isHoliday: (date) => date === "2026-12-06", firstRecordDate: "2026-12-01", today });

  test("sections and class groups add up without double counting", () => {
    const date = "2026-12-01";
    const [day] = summarise([mark("1A", date, 27, 3), mark("1B", date, 20, 0), mark("5", date, 20, 5), mark("6", date, 30, 10), mark("9", date, 10, 0)], [date]);
    const figures = (scope: "1-5" | "6-8" | "school") => [day!.totals[scope].enrolled, day!.totals[scope].present, day!.totals[scope].absent, attendancePercent(day!.totals[scope])];
    expect(figures("1-5")).toEqual([75, 67, 8, 89.33]);
    expect(figures("6-8")).toEqual([40, 30, 10, 75]);
    expect(figures("school")).toEqual([125, 107, 18, 85.6]); // class 9 counts in the school total only
  });

  test("a class that wasn't marked is missing, not absent", () => {
    const [day] = summarise([mark("1A", "2026-12-01", 15, 15)], ["2026-12-01"]);
    expect(day!.totals["1-5"]).toEqual({ enrolled: 30, present: 15, absent: 15, strength: 75, markedClasses: 1, expectedClasses: 3 });
    expect(attendancePercent(day!.totals["1-5"])).toBe(50);
    expect(attendancePercent(day!.totals["6-8"])).toBeNull();
  });

  test("missing entries are counted on working days from the first record until today", () => {
    const days = summarise([mark("6", "2026-12-01", 40, 0)], ["2026-11-30", "2026-12-01", "2026-12-05", "2026-12-06", "2026-12-07"], "2026-12-05");
    expect(days.map((day) => day.isDue)).toEqual([false, true, true, false, false]);
    expect(totalPeriod(days, "school")).toEqual({ enrolled: 40, present: 40, absent: 0, markedDays: 1, missingEntries: 9 });
  });

  test("a closed class keeps its records but isn't expected afterwards", () => {
    const closed = [schoolClass("1A", 1, "A", 30, "2026-12-02")];
    const days = summarise([mark("1A", "2026-12-01", 30, 0)], ["2026-12-01", "2026-12-02"], "2026-12-31", closed);
    expect(days.map((day) => [day.totals.school.markedClasses, day.totals.school.expectedClasses])).toEqual([[1, 1], [0, 0]]);
  });
});

describe("calendar", () => {
  test("academic years run April to March", () => {
    expect([academicYearOf("2027-03-31"), academicYearOf("2027-04-01"), academicYearOf("2099-12-01")]).toEqual(["2026-27", "2027-28", "2099-00"]);
    expect([monthsOfYear("2026-27")[0], monthsOfYear("2026-27").at(-1)]).toEqual(["2026-04", "2027-03"]);
  });
  test("leap February", () => expect(datesOfMonth("2028-02")).toHaveLength(29));
});
