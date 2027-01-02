/** School API. Every route needs a signed-in user and only reaches schools shared with their Google account. */
import { FONTS } from "../assets.ts";
import type { Ctx } from "../application.ts";
import type { User } from "../db.ts";
import type { Report } from "../documents/report.ts";
import { renderReportsPdf } from "../documents/reportPdf.ts";
import { renderReportsXlsx } from "../documents/reportXlsx.ts";
import { json, readJson, type Router } from "../http.ts";
import { addDays, today } from "./calendar.ts";
import { parseAcademicYear, parseAttendance, parseClass, parseClasses, parseDate, parseDishChange, parseEmail, parseId, parseLanguage, parseMonth, parseNewId, parseNorms, parseSchool, parseStaffMember, parseStockEntry, schoolError } from "./input.ts";
import { REPORTS } from "./reports/catalog.ts";
import { reportContext, type ReportListing, type ReportPeriod } from "./reports/definition.ts";
import { changeDay, changeNorms, loadAttendance, loadMeals, markAttendance } from "./service.ts";
import type { SchoolRecords } from "./store.ts";

const MAX_RANGE_DAYS = 400;
const parsePosition = (value: string | null) => (Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);

const parsePeriod: Record<ReportPeriod, (value: string | null) => string> = {
  date: (value) => parseDate(value),
  month: parseMonth,
  year: parseAcademicYear,
  now: () => today(),
};

interface ReportFormat {
  contentType: string;
  render(reports: Report[]): Uint8Array | Promise<Uint8Array>;
}
const FORMATS: Record<string, ReportFormat> = {
  pdf: { contentType: "application/pdf", render: (reports) => renderReportsPdf(reports, FONTS) },
  xlsx: { contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", render: renderReportsXlsx },
};

export function registerSchoolRoutes(router: Router<Ctx>, requireUser: (ctx: Ctx) => User) {
  const schoolPath = "/api/schools/:schoolId";
  type Work = (input: { req: Request; params: Record<string, string>; records: SchoolRecords; query: URLSearchParams }) => Promise<unknown>;

  const read = (path: string, work: Work) =>
    router.on("GET", schoolPath + path, async (req, params, ctx) => {
      const records = await ctx.schools.open(requireUser(ctx), parseId(params.schoolId));
      const result = await work({ req, params, records, query: new URL(req.url).searchParams });
      return result instanceof Response ? result : json(result);
    });
  /** Runs in one transaction and answers 204. */
  const write = (method: "POST" | "PUT" | "DELETE", path: string, work: (input: { body: Record<string, unknown>; params: Record<string, string>; records: SchoolRecords }) => Promise<unknown>) =>
    router.on(method, schoolPath + path, async (req, params, ctx) => {
      const user = requireUser(ctx);
      const schoolId = parseId(params.schoolId);
      const body = method === "DELETE" ? {} : await readJson(req);
      await ctx.schools.change(user, schoolId, (records) => work({ body, params, records }));
      return new Response(null, { status: 204 });
    });

  router.on("GET", "/api/schools", async (_req, _params, ctx) => json({ schools: await ctx.schools.list(requireUser(ctx)) }));
  router.on("POST", "/api/schools", async (req, _params, ctx) => {
    const user = requireUser(ctx);
    const body = await readJson(req);
    return json({ school: await ctx.schools.create(user, parseSchool(body), parseNewId(body)) }, 201);
  });

  read("", ({ records }) => records.overview());
  write("PUT", "", ({ records, body }) => records.updateSchool(parseSchool(body)));
  write("POST", "/users", ({ records, body }) => records.addUser(parseEmail(body)));
  write("DELETE", "/users/:email", ({ records, params }) => records.removeUser(parseEmail({ email: params.email })));

  write("POST", "/classes", ({ records, body }) => records.addClass(parseClass(body), parseNewId(body)));
  // All or none, for setting up a school.
  write("POST", "/classes/batch", async ({ records, body }) => {
    for (const { id, input } of parseClasses(body)) await records.addClass(input, id);
  });
  write("PUT", "/classes/:id", ({ records, body, params }) => records.updateClass(parseId(params.id), parseClass(body)));
  write("DELETE", "/classes/:id", ({ records, params }) => records.closeClass(parseId(params.id), today()));

  write("POST", "/staff", ({ records, body }) => records.addStaff(parseStaffMember(body), parseNewId(body)));
  write("PUT", "/staff/:id", ({ records, body, params }) => records.updateStaff(parseId(params.id), parseStaffMember(body)));
  write("DELETE", "/staff/:id", ({ records, params }) => records.removeStaff(parseId(params.id)));

  read("/attendance", ({ records, query }) => {
    const from = parseDate(query.get("from"), "from");
    const to = parseDate(query.get("to"), "to");
    if (to < from || to > addDays(from, MAX_RANGE_DAYS)) throw schoolError(422, "invalid", "to");
    return loadAttendance(records, from, to);
  });
  write("PUT", "/attendance", ({ records, body }) => {
    const { date, entries } = parseAttendance(body);
    return markAttendance(records, date, entries);
  });

  write("PUT", "/days/:date", ({ records, body, params }) => changeDay(records, parseDate(params.date), parseDishChange(body)));
  write("DELETE", "/days/:date", ({ records, params }) => changeDay(records, parseDate(params.date), undefined));

  read("/meals", ({ records, query }) => loadMeals(records, parseMonth(query.get("month"))));
  write("PUT", "/meals/norms", ({ records, body }) => changeNorms(records, parseMonth(body.month), parseNorms(body.norms), body.isOnlyThisMonth === true));
  write("POST", "/meals/stock", ({ records, body }) => records.addStockEntry(parseStockEntry(body), parseNewId(body)));
  write("PUT", "/meals/stock/:id", ({ records, body, params }) => records.updateStockEntry(parseId(params.id), parseStockEntry(body)));
  write("DELETE", "/meals/stock/:id", ({ records, params }) => records.removeStockEntry(parseId(params.id)));

  read("/activity", async ({ records, query }) => ({ entries: await records.auditLog(parsePosition(query.get("before"))) }));

  read("/reports", async () => ({ reports: Object.entries(REPORTS).map(([name, { title, category, period }]): ReportListing => ({ name, title, category, period })) }));
  read("/reports/:name", async ({ records, params, query }) => {
    const name = params.name!;
    const definition = Object.hasOwn(REPORTS, name) ? REPORTS[name]! : null;
    if (!definition) throw schoolError(404, "unknown_report");
    const period = parsePeriod[definition.period](query.get("period"));
    const reports = await definition.build(await reportContext(records, parseLanguage(query.get("language"))), period);
    const formatName = query.get("format") ?? "json";
    if (formatName === "json") return { reports };
    const format = Object.hasOwn(FORMATS, formatName) ? FORMATS[formatName]! : null;
    if (!format) throw schoolError(422, "invalid", "format");
    // PDFs open in the browser, ready to print; spreadsheets download.
    const disposition = `${formatName === "pdf" ? "inline" : "attachment"}; filename="${name}-${period}.${formatName}"`;
    return new Response(Buffer.from(await format.render(reports)), { headers: { "content-type": format.contentType, "content-disposition": disposition, "cache-control": "no-store" } });
  });
}
