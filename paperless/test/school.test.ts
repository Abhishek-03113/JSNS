import { afterAll, beforeAll, describe, expect, setSystemTime, test } from "bun:test";
import { SQL } from "bun";
import { inflateRawSync } from "node:zlib";
import { createApp, type App } from "../src/application.ts";
import { loadConfig, type Config } from "../src/config.ts";
import type { Report } from "../src/documents/report.ts";
import { addDays, today } from "../src/school/calendar.ts";
import { SchoolRecords } from "../src/school/store.ts";
import type { Balance } from "../src/school/meals/accounts.ts";
import { DEFAULT_NORMS } from "../src/school/meals/defaultNorms.ts";
import { mockEnv, startMockGoogle, type MockGoogle } from "./mockGoogle.ts";

const DB_URL = process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5432/paperless_test";
const BASE = "http://app.test";
const TUESDAY = "2026-12-01";
const SUNDAY = "2026-12-06";

let google: MockGoogle;
let app: App;
let config: Config;
let teacher: string;
let stranger: string;
let school: string;
let classId: Record<string, string> = {};

async function signIn(email: string): Promise<string> {
  const user = await app.store.upsertUser({ google_sub: "sub-" + email, email, name: email, picture: "" });
  return "fb_session=" + (await app.store.createSession(user.id, 1)).token;
}
function call(method: string, path: string, body?: unknown, cookie = teacher) {
  const headers: Record<string, string> = { cookie, origin: BASE, "content-type": "application/json" };
  return app.fetch(new Request(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
}
async function ok<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await call(method, path, body);
  if (res.status >= 300) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}
async function refusal(method: string, path: string, body?: unknown, cookie = teacher): Promise<[number, string]> {
  const res = await call(method, path, body, cookie);
  return [res.status, ((await res.json()) as { error: { code: string } }).error.code];
}
const mark = (date: string, entries: Record<string, [present: number, absent: number]>) => ({
  date,
  entries: Object.entries(entries).map(([name, [present, absent]]) => ({ classId: classId[name], present, absent })),
});
const attendanceOn = async (date: string) => (await ok("GET", `${school}/attendance?from=${date}&to=${date}`)).days[0];

beforeAll(async () => {
  google = startMockGoogle();
  const reset = new SQL(DB_URL);
  await reset.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await reset.close();
  config = loadConfig({ BASE_URL: BASE, GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret", SESSION_SECRET: "x".repeat(40), APPS_SCRIPT_EXECUTOR_ID: "executor", DATABASE_URL: DB_URL, ...mockEnv(google) });
  app = await createApp(config);
  teacher = await signIn("teacher@example.com");
  stranger = await signIn("stranger@example.com");
  const created = await ok("POST", "/api/schools", { name: "जि.प. प्राथमिक शाळा", profile: { cluster: "केंद्र १", block: "तालुका १" } });
  school = `/api/schools/${created.school.id}`;
  for (const [grade, section, enrolled] of [[1, "A", 30], [1, "B", 20], [5, "", 25], [6, "", 40]] as const) await ok("POST", school + "/classes", { grade, section, enrolled });
  const { classes } = await ok("GET", school);
  classId = Object.fromEntries(classes.map((c: { id: string; grade: number; section: string }) => [c.grade + c.section, c.id]));
});
afterAll(async () => {
  await app.close();
  google.stop();
});

describe("access", () => {
  test("a school is invisible to everyone it isn't shared with", async () => {
    expect(await (await call("GET", "/api/schools", undefined, stranger)).json()).toEqual({ schools: [] });
    for (const path of ["", "/attendance?from=2026-12-01&to=2026-12-01", "/meals?month=2026-12", "/activity", "/reports/school-profile?format=pdf"]) {
      expect(await refusal("GET", school + path, undefined, stranger)).toEqual([404, "not_found"]);
    }
    expect(await refusal("PUT", school + "/attendance", mark(TUESDAY, { "1A": [30, 0] }), stranger)).toEqual([404, "not_found"]);
    expect(await refusal("POST", school + "/staff", { name: "X", role: "teacher" }, stranger)).toEqual([404, "not_found"]);
  });

  test("adding a colleague's Google account shares the school; the last person can't leave", async () => {
    await ok("POST", school + "/users", { email: "Stranger@Example.com" });
    expect((await call("GET", school, undefined, stranger)).status).toBe(200);
    await ok("DELETE", school + "/users/stranger%40example.com");
    expect((await call("GET", school, undefined, stranger)).status).toBe(404);
    expect(await refusal("DELETE", school + "/users/teacher%40example.com")).toEqual([409, "last_user"]);
  });

  test("another server instance stops reading within 30 seconds of losing access, and can't write at all", async () => {
    const other = await createApp(config);
    const from = (cookie: string, method: string, body?: unknown) =>
      other.fetch(new Request(BASE + school + (method === "GET" ? "" : "/attendance"), { method, headers: { cookie, origin: BASE, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }));
    try {
      await ok("POST", school + "/users", { email: "stranger@example.com" });
      expect((await from(stranger, "GET")).status).toBe(200);
      await ok("DELETE", school + "/users/stranger%40example.com");
      expect((await from(stranger, "PUT", mark(TUESDAY, { "1A": [30, 0] }))).status).toBe(404);
      setSystemTime(new Date(Date.now() + 31_000));
      expect((await from(stranger, "GET")).status).toBe(404);
      setSystemTime();

      const leaving = await signIn("teacher@example.com");
      expect((await from(leaving, "GET")).status).toBe(200);
      await app.fetch(new Request(BASE + "/auth/logout", { method: "POST", headers: { cookie: leaving, origin: BASE } }));
      expect((await call("GET", school, undefined, leaving)).status).toBe(401);
      expect((await from(leaving, "PUT", mark(TUESDAY, { "1A": [30, 0] }))).status).toBe(401);
      setSystemTime(new Date(Date.now() + 31_000));
      expect((await from(leaving, "GET")).status).toBe(401);
    } finally {
      setSystemTime();
      await other.close();
    }
  });

  test("another school's class can't be marked or used", async () => {
    const other = (await ok("POST", "/api/schools", { name: "Other" })).school.id;
    expect(await refusal("PUT", `/api/schools/${other}/attendance`, mark(TUESDAY, { "1A": [30, 0] }))).toEqual([404, "not_found"]);
  });

  test("signed out requests are refused", async () => {
    expect((await call("GET", "/api/schools", undefined, "")).status).toBe(401);
  });
});

describe("school records", () => {
  test("profile and facilities are saved, and bad values name their field", async () => {
    const input = { name: "जि.प. प्राथमिक शाळा", profile: { cluster: "केंद्र १", block: "तालुका १", phone: "02426 123456" }, facilities: { classrooms: 7, library: false } };
    await ok("PUT", school, input);
    const saved = (await ok("GET", school)).school;
    expect([saved.profile.phone, saved.facilities.classrooms, saved.facilities.library, saved.facilities.ramp]).toEqual(["02426 123456", 7, false, null]);
    const res = await call("PUT", school, { ...input, facilities: { classrooms: -1 } });
    expect([res.status, await res.json()]).toEqual([422, { error: { code: "negative", message: "It can't be less than zero", details: { field: "classrooms" } } }]);
  });

  test("the same class and section can't be added twice", async () => {
    expect(await refusal("POST", school + "/classes", { grade: 1, section: "a", enrolled: 5 })).toEqual([409, "class_exists"]);
  });

  test("a new school's classes are added together or not at all", async () => {
    const fresh = `/api/schools/${(await ok("POST", "/api/schools", { name: "New" })).school.id}`;
    const classes = [{ grade: 1, section: "", enrolled: 28 }, { grade: 2, section: "", enrolled: 31 }];
    expect(await refusal("POST", fresh + "/classes/batch", { classes: [...classes, classes[0]] })).toEqual([409, "class_exists"]);
    expect((await ok("GET", fresh)).classes).toEqual([]);
    await ok("POST", fresh + "/classes/batch", { classes });
    expect((await ok("GET", fresh)).classes.map((c: { enrolled: number }) => c.enrolled)).toEqual([28, 31]);
  });

  test("sending something new again, after its answer was lost, doesn't add it twice", async () => {
    const schoolId = crypto.randomUUID();
    for (let i = 0; i < 2; i++) expect((await ok("POST", "/api/schools", { id: schoolId, name: "Retried" })).school.id).toBe(schoolId);
    const path = `/api/schools/${schoolId}`;
    const [classId, staffId, entryId] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    const delivery = (rice: number) => ({ id: entryId, kind: "received", classGroup: "1-5", date: TUESDAY, quantities: { rice, moongDal: 2 } });
    for (let i = 0; i < 2; i++) {
      await ok("POST", path + "/classes/batch", { classes: [{ id: classId, grade: 1, section: "", enrolled: 10 }] });
      await ok("POST", path + "/staff", { id: staffId, name: "Cook", role: "cook" });
      await ok("POST", path + "/meals/stock", delivery(50));
    }
    const logged = (await ok("GET", path + "/activity")).entries.length;
    expect(logged).toBe(4);
    // Corrected before the second try.
    await ok("POST", path + "/meals/stock", delivery(60));
    const { classes, staff } = await ok("GET", path);
    expect([classes.length, staff.length]).toEqual([1, 1]);
    const { entries } = (await ok("GET", `${path}/meals?month=${TUESDAY.slice(0, 7)}`)).account.groups["1-5"];
    expect(entries.map((entry: { quantities: unknown }) => entry.quantities)).toEqual([{ rice: 60, moongDal: 2 }]);
    // Nobody else can use the id to reach the school.
    expect(await refusal("POST", "/api/schools", { id: schoolId, name: "Retried" }, stranger)).toEqual([404, "not_found"]);
  });

  test("removing a class teacher leaves the class without one", async () => {
    await ok("POST", school + "/staff", { name: "श्रीमती पाटील", role: "teacher" });
    const teacherId = (await ok("GET", school)).staff[0].id;
    await ok("PUT", `${school}/classes/${classId["5"]}`, { grade: 5, section: "", enrolled: 25, teacherId });
    await ok("DELETE", `${school}/staff/${teacherId}`);
    expect((await ok("GET", school)).classes.find((c: { id: string }) => c.id === classId["5"]).teacherId).toBeNull();
  });
});

describe("daily attendance", () => {
  test("counts must add up to the enrolled number, and a refused batch saves nothing", async () => {
    expect(await refusal("PUT", school + "/attendance", mark(TUESDAY, { "1A": [28, 2], "1B": [20, 1] }))).toEqual([422, "total_mismatch"]);
    expect(await refusal("PUT", school + "/attendance", mark(TUESDAY, { "1A": [31, -1] }))).toEqual([422, "negative"]);
    expect((await attendanceOn(TUESDAY)).totals.school.markedClasses).toBe(0);
  });

  test("marking again corrects the entry instead of adding a second one", async () => {
    await ok("PUT", school + "/attendance", mark(TUESDAY, { "1A": [28, 2], "1B": [20, 0], "5": [20, 5], "6": [30, 10] }));
    await ok("PUT", school + "/attendance", mark(TUESDAY, { "1A": [25, 5] }));
    const day = await attendanceOn(TUESDAY);
    expect(day.totals["1-5"]).toMatchObject({ enrolled: 75, present: 65, absent: 10, markedClasses: 3 });
    expect(day.totals.school).toMatchObject({ enrolled: 115, present: 95, absent: 20, markedClasses: 4, expectedClasses: 4 });
  });

  test("new admissions don't change old records, which can still be corrected", async () => {
    await ok("PUT", `${school}/classes/${classId["1B"]}`, { grade: 1, section: "B", enrolled: 21 });
    await ok("PUT", school + "/attendance", mark(TUESDAY, { "1B": [19, 1] }));
    expect((await attendanceOn(TUESDAY)).totals["1-5"]).toMatchObject({ enrolled: 75, present: 64 });
    await ok("PUT", `${school}/classes/${classId["1B"]}`, { grade: 1, section: "B", enrolled: 20 });
  });

  test("not for the future or a holiday, and a marked day can't become a holiday", async () => {
    expect(await refusal("PUT", school + "/attendance", mark(addDays(today(), 1), { "1A": [30, 0] }))).toEqual([422, "future_date"]);
    expect(await refusal("PUT", school + "/attendance", mark(SUNDAY, { "1A": [30, 0] }))).toEqual([409, "holiday"]);
    expect(await refusal("PUT", `${school}/days/${TUESDAY}`, { dish: null })).toEqual([409, "has_attendance"]);
    await ok("PUT", `${school}/days/2026-12-02`, { dish: null });
    expect(await refusal("PUT", school + "/attendance", mark("2026-12-02", { "1A": [30, 0] }))).toEqual([409, "holiday"]);
    await ok("DELETE", `${school}/days/2026-12-02`);
    expect((await attendanceOn("2026-12-02")).isHoliday).toBe(false);
  });

  test("an entry can be cleared, and unmarked classes show as missing", async () => {
    await ok("PUT", school + "/attendance", mark("2026-12-03", { "1A": [30, 0], "1B": [20, 0] }));
    await ok("PUT", school + "/attendance", { date: "2026-12-03", entries: [{ classId: classId["1B"], present: null, absent: null }] });
    expect((await attendanceOn("2026-12-03")).totals.school).toMatchObject({ markedClasses: 1, expectedClasses: 4, enrolled: 30, strength: 115 });
  });
});

describe("mid-day meal", () => {
  test("plates come from class attendance", async () => {
    await ok("POST", school + "/meals/stock", { kind: "received", date: "2026-12-02", classGroup: "1-5", quantities: { rice: 50, matki: 5 } });
    const { account, missingEntries } = await ok("GET", school + "/meals?month=2026-12");
    const primary = account.groups["1-5"];
    expect(primary.plates).toBe(64 + 30);
    expect(primary.closing.rice).toBeCloseTo(50 - 9.4, 6);
    expect(primary.closing.matki).toBeCloseTo(5 - 64 * 0.02, 6); // Tuesday's dish
    expect(primary.cost).toBe(Math.round(94 * 2.59));
    expect(missingEntries["1-5"]).toBeGreaterThan(0);
  });

  test("one opening balance a month, kept on the first", async () => {
    const opening = { kind: "opening", date: "2026-12-15", classGroup: "6-8", quantities: { rice: 10 } };
    await ok("POST", school + "/meals/stock", opening);
    expect(await refusal("POST", school + "/meals/stock", opening)).toEqual([409, "stock_entry_exists"]);
    const entry = (await ok("GET", school + "/meals?month=2026-12")).account.groups["6-8"].entries[0];
    expect(entry.date).toBe("2026-12-01");
    await ok("DELETE", `${school}/meals/stock/${entry.id}`);
  });

  test("new quantities apply from their month on, and a cooked dish can't be dropped", async () => {
    await ok("PUT", school + "/meals/norms", { month: "2027-01", norms: { ...DEFAULT_NORMS, costPerPlate: { "1-5": 3, "6-8": 4 } } });
    expect((await ok("GET", school + "/meals?month=2026-12")).account.norms.costPerPlate["1-5"]).toBe(2.59);
    expect((await ok("GET", school + "/meals?month=2027-02")).account.norms.costPerPlate["1-5"]).toBe(3);
    await ok("PUT", `${school}/days/2026-12-03`, { dish: "मटार पुलाव" });
    const plan = Array<string>(6).fill("मसालेभात");
    const fewer = { ...DEFAULT_NORMS, dishes: DEFAULT_NORMS.dishes.filter((dish) => dish.name === "मसालेभात"), weekPlans: [plan, plan] };
    expect(await refusal("PUT", school + "/meals/norms", { month: "2026-12", norms: fewer })).toEqual([409, "dish_in_use"]);
    expect(await refusal("PUT", `${school}/days/2026-12-03`, { dish: "Pizza" })).toEqual([422, "unknown_dish"]);
    await ok("DELETE", `${school}/days/2026-12-03`);
  });

  test("a menu can change for one month only, or from a month on", async () => {
    const orderIn = async (month: string) => (await ok("GET", `${school}/meals?month=${month}`)).account.norms.weekOrder;
    const same = [0, 0, 0, 0, 0, 0];
    const usual = DEFAULT_NORMS.weekOrder;
    const put = (month: string, weekOrder: unknown, isOnlyThisMonth = false) => ["PUT", school + "/meals/norms", { month, isOnlyThisMonth, norms: { ...DEFAULT_NORMS, weekOrder } }] as const;
    await ok(...put("2028-03", same, true));
    expect([await orderIn("2028-02"), await orderIn("2028-03"), await orderIn("2028-04")]).toEqual([usual, same, usual]);
    const turned = [1, 0, 1, 0, 1, 0];
    await ok(...put("2028-02", turned));
    expect([await orderIn("2028-01"), await orderIn("2028-02"), await orderIn("2028-03"), await orderIn("2028-05")]).toEqual([usual, turned, turned, turned]);
    for (const wrong of [[0, 1], [0, 1, 0, 1, 0, 2], [0, 1, 0, 1, 0, -1], "01"]) expect((await refusal(...put("2028-02", wrong)))[0]).toBe(422);
    // Norms saved before weeks could be chosen have no order.
    const { weekOrder: _, ...old } = DEFAULT_NORMS;
    await ok("PUT", school + "/meals/norms", { month: "2028-06", norms: old });
    expect(await orderIn("2028-06")).toEqual(usual);
  });
});

describe("reports", () => {
  const report = async (name: string, period: string, language = "en") => (await ok<{ reports: Report[] }>("GET", `${school}/reports/${name}?period=${period}&language=${language}`)).reports;
  const totals = (r: Report) => r.sections.flatMap((section) => (section.kind === "table" ? section.rows.filter((row) => row.isTotal).map((row) => row.cells) : []));

  test("daily, monthly and yearly totals agree with the records", async () => {
    const school95 = [115, 94, 21, 81.74];
    expect(totals((await report("daily-attendance", TUESDAY))[0]!).at(-1)).toEqual(["Whole school", "4 / 4", ...school95]);
    const month = [145, 124, 21, 85.52]; // the 1st, and class 1A on the 3rd
    expect(totals((await report("monthly-attendance", "2026-12"))[0]!)[0]!.slice(10, 14)).toEqual(month);
    const year = totals((await report("yearly-attendance", "2026-27"))[0]!)[0]!;
    expect([year[1], ...year.slice(11, 15)]).toEqual([2, ...month]);
  });

  test("a day nobody marked is blank, not zero", async () => {
    const table = (await report("monthly-attendance", "2026-12"))[0]!.sections[0]!;
    if (table.kind !== "table") throw new Error("expected a table");
    expect(table.rows[1]!.cells).toEqual(["02/12/2026", "Wednesday", ...Array(12).fill(null), "Not marked"]);
  });

  test("Marathi PDFs embed the Devanagari font", async () => {
    for (const [name, period] of [["form-b", "2026-12"], ["meal-register", "2026-12"], ["school-profile", ""]]) {
      const res = await call("GET", `${school}/reports/${name}?period=${period}&format=pdf&language=mr`);
      const pdf = Buffer.from(await res.arrayBuffer()).toString("latin1");
      expect(res.headers.get("content-type")).toBe("application/pdf");
      expect(pdf.startsWith("%PDF-")).toBe(true);
      expect(pdf).toMatch(/\/FontFile2[\s\S]*NotoSansDevanagari/);
      expect(pdf).not.toContain("Helvetica");
    }
  });

  test("Excel holds the same numbers, as numbers", async () => {
    const res = await call("GET", `${school}/reports/daily-attendance?period=${TUESDAY}&format=xlsx&language=mr`);
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="daily-attendance-${TUESDAY}.xlsx"`);
    const sheet = zipEntry(Buffer.from(await res.arrayBuffer()), "xl/worksheets/sheet1.xml");
    expect(sheet).toContain("संपूर्ण शाळा");
    expect(sheet).toContain("<v>81.74</v>");
  });

  test("unknown reports, periods and formats are refused", async () => {
    expect(await refusal("GET", school + "/reports/constructor")).toEqual([404, "unknown_report"]);
    expect(await refusal("GET", school + "/reports/form-b?period=2026-13")).toEqual([422, "month"]);
    expect(await refusal("GET", school + "/reports/form-b?period=2026-12&format=doc")).toEqual([422, "invalid"]);
  });
});

describe("closing a class and the activity log", () => {
  test("a class with attendance is closed, one without is deleted", async () => {
    await ok("POST", school + "/classes", { grade: 7, section: "", enrolled: 12 });
    const seventh = (await ok("GET", school)).classes.find((c: { grade: number }) => c.grade === 7).id;
    await ok("DELETE", `${school}/classes/${seventh}`);
    await ok("DELETE", `${school}/classes/${classId["6"]}`);
    const { classes } = await ok("GET", school);
    expect(classes.find((c: { id: string }) => c.id === seventh)).toBeUndefined();
    expect(classes.find((c: { id: string }) => c.id === classId["6"]).closedOn).toBe(today());
    expect((await attendanceOn(TUESDAY)).totals["6-8"].present).toBe(30);
  });

  test("changes are logged with who made them and what they were before", async () => {
    const { entries } = await ok("GET", school + "/activity");
    expect(entries[0]).toMatchObject({ subject: "class", userEmail: "teacher@example.com", before: { closedOn: null }, after: { closedOn: today() } });
    const corrections = [];
    for (let before = ""; ; ) {
      const page = (await ok("GET", `${school}/activity?before=${before}`)).entries;
      if (!page.length) break;
      corrections.push(...page.filter((entry: { subject: string; before: unknown; after: unknown }) => entry.subject === "attendance" && entry.before && entry.after));
      before = String(page.at(-1).id);
    }
    expect(corrections.at(-1)).toMatchObject({ before: { present: 28 }, after: { present: 25 } });
  });
});

describe("stored meal balances", () => {
  const MONTHS = ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  let book: string;
  let id: string;
  let classes: { id: string; grade: number; section: string; enrolled: number }[];
  const db = () => app.store.sql;
  const meals = (month: string) => ok("GET", `${book}/meals?month=${month}`);
  const stored = async () => (await db()`SELECT to_char(month, 'YYYY-MM') AS month FROM meal_balances WHERE school_id = ${id} ORDER BY month`).map((row: { month: string }) => row.month);

  beforeAll(async () => {
    id = (await ok("POST", "/api/schools", { name: "Balances" })).school.id;
    book = `/api/schools/${id}`;
    for (const grade of [4, 5, 6]) await ok("POST", book + "/classes", { grade, section: "", enrolled: 30 });
    classes = (await ok("GET", book)).classes;
  });

  test("any change to past records gives the same accounts as adding everything up again", async () => {
    let seed = 20270102;
    const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
    const pick = <T>(list: T[]) => list[random(list.length)]!;
    const day = () => `${pick(MONTHS)}-${String(1 + random(28)).padStart(2, "0")}`;
    const stock: string[] = [];
    const entry = () => ({ classGroup: pick(["1-5", "6-8"]), date: day(), kind: pick(["received", "purchased", "spoiled"]), quantities: { rice: 1 + random(300) / 4, turDal: random(40) / 8 } });
    const attendance = async () => {
      const present = random(31);
      await call("PUT", book + "/attendance", { date: day(), entries: classes.map(({ id: classId }) => (random(6) ? { classId, present, absent: 30 - present } : { classId, present: null, absent: null })) });
    };
    const changes: (() => Promise<unknown>)[] = [
      attendance,
      attendance,
      attendance,
      async () => {
        const added = crypto.randomUUID();
        if ((await call("POST", book + "/meals/stock", { ...entry(), id: added })).ok) stock.push(added);
      },
      () => call("PUT", `${book}/meals/stock/${pick(stock)}`, entry()),
      () => call("DELETE", `${book}/meals/stock/${stock.splice(random(stock.length), 1)[0]}`),
      () => call("PUT", `${book}/days/${day()}`, { dish: random(4) ? pick(DEFAULT_NORMS.dishes).name : null }),
      () => call("DELETE", `${book}/days/${day()}`),
      () => {
        const dishes = DEFAULT_NORMS.dishes.map((dish) => ({ ...dish, gramsPerChild: { "1-5": { ...dish.gramsPerChild["1-5"], rice: 50 + random(100) }, "6-8": dish.gramsPerChild["6-8"] } }));
        return call("PUT", book + "/meals/norms", { month: pick(MONTHS), norms: { ...DEFAULT_NORMS, dishes }, isOnlyThisMonth: !!random(2) });
      },
      () => {
        const schoolClass = classes[1]!;
        schoolClass.grade = schoolClass.grade === 5 ? 7 : 5;
        return call("PUT", `${book}/classes/${schoolClass.id}`, { grade: schoolClass.grade, section: "", enrolled: 30 });
      },
      () => db()`UPDATE class_attendance SET present = absent, absent = present WHERE school_id = ${id} AND date = ${day()}::date`,
    ];
    // Every day is marked to begin with, so that each change counts.
    await db()`
      INSERT INTO class_attendance (school_id, class_id, date, enrolled, present, absent)
      SELECT school_id, id, day::date, 30, 20, 10 FROM school_classes, generate_series('2026-08-01'::date, '2026-12-31'::date, '1 day') day
      WHERE school_id = ${id} AND extract(dow FROM day) <> 0`;
    let kept = 0;
    for (let i = 0; i < 250; i++) {
      await pick(changes)();
      const months = [pick(MONTHS), pick(MONTHS)];
      const quick = await Promise.all(months.map(meals));
      kept += (await stored()).length;
      const before = await db()`DELETE FROM meal_balances WHERE school_id = ${id} RETURNING *`;
      for (const [at, month] of months.entries()) {
        await db()`DELETE FROM meal_balances WHERE school_id = ${id}`;
        expect(quick[at]).toEqual(await meals(month));
      }
      // Go on with the balances there were, so that wrong ones would be carried along.
      await db()`DELETE FROM meal_balances WHERE school_id = ${id}`;
      for (const row of before) await db()`INSERT INTO meal_balances (school_id, month, calc_version, closing) VALUES (${id}, ${row.month}, ${row.calc_version}, ${JSON.stringify(row.closing)}::text::jsonb)`;
    }
    expect(kept).toBeGreaterThan(250);
  }, 60_000);

  test("a change drops the balances from its month on, and only those", async () => {
    await call("DELETE", `${book}/days/2026-10-07`);
    for (const month of MONTHS) await meals(month);
    await meals("2027-01");
    expect(await stored()).toEqual(MONTHS);
    await ok("POST", book + "/meals/stock", { classGroup: "1-5", date: "2026-10-09", kind: "received", quantities: { rice: 1 } });
    expect(await stored()).toEqual(["2026-08", "2026-09"]);
  });

  test("a balance from records that have changed since, or are changing now, isn't kept", async () => {
    await db()`DELETE FROM meal_balances WHERE school_id = ${id}`;
    const [{ epoch }] = await db()`SELECT balance_epoch::int AS epoch FROM schools WHERE id = ${id}`;
    const records = new SchoolRecords(db(), id, (await app.store.getUserByEmail("teacher@example.com"))!);
    const balance = { "1-5": {}, "6-8": {} } as Balance;
    await db().begin(async (tx) => {
      await tx`SELECT 1 FROM schools WHERE id = ${id} FOR NO KEY UPDATE`;
      await records.keepBalance("2026-08", balance, epoch);
    });
    expect(await stored()).toEqual([]);
    await ok("POST", book + "/meals/stock", { classGroup: "1-5", date: "2026-08-03", kind: "received", quantities: { rice: 1 } });
    await records.keepBalance("2026-08", balance, epoch);
    expect(await stored()).toEqual([]);
    await records.keepBalance("2026-08", balance, epoch + 1);
    expect(await stored()).toEqual(["2026-08"]);
    await db()`DELETE FROM meal_balances WHERE school_id = ${id}`;
  });

  test("a school with balances can be deleted", async () => {
    await meals("2026-12");
    await db()`DELETE FROM school_audit_log WHERE school_id = ${id}`;
    await db()`DELETE FROM class_attendance WHERE school_id = ${id}`;
    await meals("2026-12");
    await db()`DELETE FROM schools WHERE id = ${id}`;
    expect(await stored()).toEqual([]);
  });
});

describe("under load", () => {
  test("requests beyond the limit are turned away at once and the rest are answered", async () => {
    const small = await createApp({ ...config, maxRequests: 2 });
    try {
      const results = await Promise.all(Array.from({ length: 6 }, () => small.fetch(new Request(BASE + "/api/schools", { headers: { cookie: teacher } }))));
      expect(results.map((res) => res.status)).toEqual([200, 200, 503, 503, 503, 503]);
      expect(results[2]!.headers.get("retry-after")).toBe("2");
      expect(((await results[2]!.json()) as { error: { code: string } }).error.code).toBe("busy");
      expect((await small.fetch(new Request(BASE + "/api/schools", { headers: { cookie: teacher } }))).status).toBe(200);
    } finally {
      await small.close();
    }
  });

  test("a change stuck behind another gives up after two seconds and changes nothing", async () => {
    const other = new SQL(DB_URL);
    const before = await attendanceOn(TUESDAY);
    try {
      await other.begin(async (tx) => {
        await tx`SELECT 1 FROM schools WHERE id = ${school.split("/").at(-1)} FOR NO KEY UPDATE`;
        expect(await refusal("PUT", school + "/attendance", mark(TUESDAY, { "1A": [1, 29] }))).toEqual([503, "busy"]);
      });
    } finally {
      await other.close();
    }
    expect(await attendanceOn(TUESDAY)).toEqual(before);
  });
});

/** One file from a zip archive made without data descriptors. */
function zipEntry(archive: Buffer, name: string): string {
  for (let at = 0; archive.readUInt32LE(at) === 0x04034b50; ) {
    const size = archive.readUInt32LE(at + 18);
    const nameLength = archive.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + archive.readUInt16LE(at + 28);
    if (archive.toString("utf8", at + 30, at + 30 + nameLength) === name) return inflateRawSync(archive.subarray(start, start + size)).toString("utf8");
    at = start + size;
  }
  throw new Error("not in the archive: " + name);
}
