/** School tables. A SchoolRecords is bound to one school the user may open, so no query can reach another school's rows. */
import { isDeepStrictEqual } from "node:util";
import type { SQL, TransactionSQL } from "bun";
import type { User } from "../db.ts";
import { Recent } from "../recent.ts";
import type { AttendanceRecord, SchoolClass } from "./attendance.ts";
import { firstDateOf } from "./calendar.ts";
import { schoolError, type ClassInput, type SchoolInput } from "./input.ts";
import type { MessageKey } from "./i18n.ts";
import { BALANCE_VERSION, type Balance, type StockEntry } from "./meals/accounts.ts";
import { DEFAULT_WEEK_ORDER, type MealNorms } from "./meals/norms.ts";
import type { StaffMember } from "./profile.ts";

export interface School extends SchoolInput {
  id: string;
}
export interface SchoolListing {
  id: string;
  name: string;
}
export interface ClassRecord extends SchoolClass {
  teacherId: string | null;
}
export interface StaffRecord extends StaffMember {
  id: string;
}
export interface StockRecord extends StockEntry {
  id: string;
}
export interface DayChange {
  date: string;
  /** null is a holiday. */
  dish: string | null;
}
/** `after: null` clears the entry. */
export interface AttendanceChange {
  before: AttendanceRecord | null;
  after: AttendanceRecord | null;
}
export interface NormsRecord {
  fromMonth: string;
  norms: MealNorms;
}
export interface MealBook {
  classes: ClassRecord[];
  /** The month's attendance. */
  records: AttendanceRecord[];
  firstRecordDate: string | null;
  changes: DayChange[];
  /** Children present in the months before, back to the stored balance. */
  earlier: { date: string; grade: number; present: number }[];
  /** Oldest first. */
  stockEntries: StockRecord[];
  norms: NormsRecord[];
  /** The latest stored balance of a month before this one. */
  balance: { month: string; closing: Balance } | null;
  epoch: number;
}
export type AuditSubject = MessageKey extends infer K ? (K extends `subject.${infer S}` ? S : never) : never;
export interface AuditEntry {
  id: number;
  userEmail: string;
  subject: AuditSubject;
  before: unknown;
  after: unknown;
  createdAt: Date;
}

const AUDIT_PAGE = 50;
const jsonOrNull = (value: unknown) => (value == null ? null : JSON.stringify(value));
/** Postgres reports which constraint a duplicate or dangling row broke. */
const brokeConstraint = (error: unknown, name: string) => error instanceof Error && (error as { constraint?: string }).constraint === name;

/** Two parts that can't contain a space, so keys can't be confused. */
const memberKey = (schoolId: string, email: string) => `${schoolId} ${email}`.toLowerCase();

export class SchoolStore {
  /** Who was found to have access to which school. */
  private readonly members = new Recent<true>();

  constructor(private readonly sql: SQL) {}

  async list(user: User): Promise<SchoolListing[]> {
    return [...(await this.sql`
      SELECT s.id, s.name FROM schools s JOIN school_users u ON u.school_id = s.id
      WHERE u.email = lower(${user.email}) ORDER BY s.created_at`)] as SchoolListing[];
  }

  /** The person who adds a school is its first user. Sent again with the same id, it is the same school. */
  async create(user: User, input: SchoolInput, id: string): Promise<School> {
    const isNew = await this.sql.begin(async (tx) => {
      const added = await tx`
        INSERT INTO schools (id, name, profile, facilities)
        VALUES (${id}, ${input.name}, ${JSON.stringify(input.profile)}::jsonb, ${JSON.stringify(input.facilities)}::jsonb) ON CONFLICT (id) DO NOTHING RETURNING id`;
      if (!added.length) return false;
      await tx`INSERT INTO school_users (school_id, email) VALUES (${id}, lower(${user.email}))`;
      await new SchoolRecords(tx, id, user).log("school", null, input);
      return true;
    });
    return isNew ? { id, ...input } : (await this.open(user, id)).school();
  }

  /** For reading. Access may have been checked up to 30 seconds ago. */
  async open(user: User, schoolId: string): Promise<SchoolRecords> {
    const isMember = await this.members.get(memberKey(schoolId, user.email), async () => {
      const [row] = await this.sql`SELECT 1 FROM school_users WHERE school_id = ${schoolId} AND email = lower(${user.email})`;
      return row ? { value: true } : null;
    });
    if (!isMember) throw schoolError(404, "not_found");
    return new SchoolRecords(this.sql, schoolId, user);
  }

  /** For writing: one transaction, with changes to the same school taking turns so that checks hold until commit. Access is always checked here, never remembered. */
  async change<T>(user: User, schoolId: string, work: (records: SchoolRecords) => Promise<T>): Promise<T> {
    const removed = new Set<string>();
    const done = this.sql.begin(async (tx) => {
      // Waiting longer would only hold a connection that others need.
      await tx`SELECT set_config('lock_timeout', '2s', true), set_config('statement_timeout', '5s', true)`;
      const [row] = await tx`
        SELECT 1 FROM schools s WHERE s.id = ${schoolId}
          AND EXISTS (SELECT 1 FROM school_users u WHERE u.school_id = s.id AND u.email = lower(${user.email}))
        FOR NO KEY UPDATE`;
      if (!row) throw schoolError(404, "not_found");
      return work(new SchoolRecords(tx, schoolId, user, removed));
    });
    try {
      return await done;
    } finally {
      // After the commit, and also when its answer was lost.
      if (removed.size) this.members.forget((key) => removed.has(key));
    }
  }
}

/** Adding something whose id is already there corrects it: the first answer was lost and the sender tried again. */
export class SchoolRecords {
  constructor(
    private readonly sql: SQL | TransactionSQL,
    private readonly schoolId: string,
    private readonly user: User,
    /** Filled with the access taken away in this transaction. */
    private readonly removed = new Set<string>(),
  ) {}

  /**
   * Runs several queries as one, so a page waits for a single trip to the database on a single connection.
   * Rows come back as JSON: read dates as text.
   */
  private async together<T extends Record<string, unknown[]>>(queries: { [Name in keyof T]: SQL.Query<any> }): Promise<T> {
    const parts = Object.entries(queries).map(([name, query]) => this.sql`SELECT ${name}::text AS name, coalesce(json_agg(part), '[]') AS rows FROM (${query}) part`);
    const answers = await parts.reduce((all, part) => this.sql`${all} UNION ALL ${part}`);
    return Object.fromEntries(answers.map(({ name, rows }: { name: string; rows: unknown[] }) => [name, rows])) as T;
  }

  /** Everything the school pages start from. */
  async overview(): Promise<{ school: School; classes: ClassRecord[]; staff: StaffRecord[]; users: string[] }> {
    const { school, classes, staff, users } = await this.together<{ school: School[]; classes: ClassRecord[]; staff: StaffRecord[]; users: { email: string }[] }>({
      school: this.schoolQuery(),
      classes: this.classesQuery(),
      staff: this.staffQuery(),
      users: this.usersQuery(),
    });
    return { school: school[0]!, classes, staff, users: users.map(({ email }) => email) };
  }

  /** What the attendance of a period is worked out from. */
  async attendanceBook(from: string, to: string): Promise<{ classes: ClassRecord[]; records: AttendanceRecord[]; changes: DayChange[]; firstRecordDate: string | null }> {
    const { first, ...book } = await this.together<{ classes: ClassRecord[]; records: AttendanceRecord[]; changes: DayChange[]; first: { date: string | null }[] }>({
      classes: this.classesQuery(),
      records: this.attendanceQuery(from, to),
      changes: this.dayChangesQuery(from, to),
      first: this.firstAttendanceQuery(),
    });
    return { ...book, firstRecordDate: first[0]!.date };
  }

  /**
   * What a month's meal account is worked out from. History goes back only to the latest stored balance, and
   * earlier attendance comes added up by grade. The epoch is read with the records, which `keepBalance` relies on.
   */
  async mealBook(from: string, to: string): Promise<MealBook> {
    const stored = this.sql`FROM meal_balances WHERE school_id = ${this.schoolId} AND calc_version = ${BALANCE_VERSION} AND month < ${from}::date`;
    const since = this.sql`coalesce((SELECT max(month) + interval '1 month' ${stored})::date, '-infinity'::date)`;
    const { first, norms, balance, epoch, ...book } = await this.together<
      Pick<MealBook, "classes" | "records" | "changes" | "earlier" | "stockEntries" | "norms"> & { first: { date: string | null }[]; balance: NonNullable<MealBook["balance"]>[]; epoch: { epoch: number }[] }
    >({
      classes: this.classesQuery(),
      records: this.attendanceQuery(from, to),
      first: this.firstAttendanceQuery(),
      changes: this.sql`SELECT date::text, dish FROM school_days WHERE school_id = ${this.schoolId} AND date >= ${since} AND date <= ${to}::date`,
      earlier: this.sql`
        SELECT a.date::text, c.grade::int, sum(a.present)::int AS present FROM class_attendance a JOIN school_classes c ON c.id = a.class_id
        WHERE a.school_id = ${this.schoolId} AND a.date >= ${since} AND a.date < ${from}::date GROUP BY a.date, c.grade`,
      stockEntries: this.sql`
        SELECT id, class_group AS "classGroup", date::text, kind, quantities FROM meal_stock_entries
        WHERE school_id = ${this.schoolId} AND date >= ${since} AND date <= ${to}::date ORDER BY date, created_at`,
      norms: this.normsQuery(),
      balance: this.sql`SELECT to_char(month, 'YYYY-MM') AS month, closing ${stored} ORDER BY meal_balances.month DESC LIMIT 1`,
      epoch: this.sql`SELECT balance_epoch::int AS epoch FROM schools WHERE id = ${this.schoolId}`,
    });
    return { ...book, norms: withWeekOrder(norms), firstRecordDate: first[0]!.date, balance: balance[0] ?? null, epoch: epoch[0]!.epoch };
  }

  /**
   * Keeps a month's closing balance, unless a record has changed since the book it came from was read or is being
   * changed now: changes hold the school's row until they commit. Left out, it is simply worked out again.
   */
  async keepBalance(month: string, closing: Balance, epoch: number) {
    try {
      await this.sql`
        WITH school AS (SELECT id FROM schools WHERE id = ${this.schoolId} AND balance_epoch = ${epoch} FOR NO KEY UPDATE SKIP LOCKED)
        INSERT INTO meal_balances (school_id, month, calc_version, closing)
        SELECT id, ${firstDateOf(month)}::date, ${BALANCE_VERSION}, ${JSON.stringify(closing)}::text::jsonb FROM school
        ON CONFLICT (school_id, month) DO UPDATE SET calc_version = excluded.calc_version, closing = excluded.closing`;
    } catch (error) {
      console.error("A closing balance couldn't be kept:", error);
    }
  }

  async log(subject: AuditSubject, before: unknown, after: unknown) {
    await this.sql`
      INSERT INTO school_audit_log (school_id, user_id, user_email, subject, before, after)
      VALUES (${this.schoolId}, ${this.user.id}, ${this.user.email}, ${subject}, ${jsonOrNull(before)}::jsonb, ${jsonOrNull(after)}::jsonb)`;
  }

  async auditLog(beforeId: number | null): Promise<AuditEntry[]> {
    return [...(await this.sql`
      SELECT id::int, user_email AS "userEmail", subject, before, after, created_at AS "createdAt" FROM school_audit_log
      WHERE school_id = ${this.schoolId} AND (${beforeId}::bigint IS NULL OR id < ${beforeId}::bigint)
      ORDER BY id DESC LIMIT ${AUDIT_PAGE}`)] as AuditEntry[];
  }

  // Profile and people

  private schoolQuery() {
    return this.sql`SELECT id, name, profile, facilities FROM schools WHERE id = ${this.schoolId}`;
  }
  async school(): Promise<School> {
    const [row] = await this.schoolQuery();
    return row as School;
  }

  async updateSchool(input: SchoolInput) {
    const { id: _, ...before } = await this.school();
    await this.sql`
      UPDATE schools SET name = ${input.name}, profile = ${JSON.stringify(input.profile)}::jsonb,
        facilities = ${JSON.stringify(input.facilities)}::jsonb, updated_at = now() WHERE id = ${this.schoolId}`;
    await this.log("school", before, input);
  }

  private usersQuery() {
    return this.sql`SELECT email FROM school_users WHERE school_id = ${this.schoolId} ORDER BY created_at, email`;
  }
  async users(): Promise<string[]> {
    const rows = await this.usersQuery();
    return rows.map((row: { email: string }) => row.email);
  }

  async addUser(email: string) {
    const added = await this.sql`INSERT INTO school_users (school_id, email) VALUES (${this.schoolId}, ${email}) ON CONFLICT DO NOTHING RETURNING email`;
    if (added.length) await this.log("user", null, { email });
  }

  async removeUser(email: string) {
    const users = await this.users();
    if (!users.includes(email)) throw schoolError(404, "not_found");
    if (users.length === 1) throw schoolError(409, "last_user");
    await this.sql`DELETE FROM school_users WHERE school_id = ${this.schoolId} AND email = ${email}`;
    this.removed.add(memberKey(this.schoolId, email));
    await this.log("user", { email }, null);
  }

  // Staff

  private staffQuery() {
    return this.sql`
      SELECT id, name, role, designation, responsibilities, subjects, phone FROM school_staff WHERE school_id = ${this.schoolId}
      ORDER BY array_position(ARRAY['headmaster', 'teacher', 'other', 'cook'], role), created_at, id`;
  }
  async staff(): Promise<StaffRecord[]> {
    return [...(await this.staffQuery())] as StaffRecord[];
  }

  async addStaff(member: StaffMember, id: string) {
    if ((await this.staff()).some((known) => known.id === id)) return this.updateStaff(id, member);
    await this.sql`
      INSERT INTO school_staff (id, school_id, name, role, designation, responsibilities, subjects, phone)
      VALUES (${id}, ${this.schoolId}, ${member.name}, ${member.role}, ${member.designation}, ${member.responsibilities}, ${member.subjects}, ${member.phone})`;
    await this.log("staff", null, member);
  }

  async updateStaff(id: string, member: StaffMember) {
    const before = find(await this.staff(), id);
    if (isUnchanged(before, member)) return;
    await this.sql`
      UPDATE school_staff SET name = ${member.name}, role = ${member.role}, designation = ${member.designation},
        responsibilities = ${member.responsibilities}, subjects = ${member.subjects}, phone = ${member.phone}, updated_at = now()
      WHERE school_id = ${this.schoolId} AND id = ${id}`;
    await this.log("staff", before, { id, ...member });
  }

  async removeStaff(id: string) {
    const before = find(await this.staff(), id);
    await this.sql`DELETE FROM school_staff WHERE school_id = ${this.schoolId} AND id = ${id}`;
    await this.log("staff", before, null);
  }

  // Classes

  private classesQuery() {
    return this.sql`
      SELECT id, grade::int, section, enrolled, teacher_id AS "teacherId", closed_on::text AS "closedOn" FROM school_classes
      WHERE school_id = ${this.schoolId} ORDER BY grade, lower(section), created_at`;
  }
  async classes(): Promise<ClassRecord[]> {
    return [...(await this.classesQuery())] as ClassRecord[];
  }

  async addClass(input: ClassInput, id: string) {
    if ((await this.classes()).some((known) => known.id === id)) return this.updateClass(id, input);
    await this.refuseDuplicateClass(
      () => this.sql`
        INSERT INTO school_classes (id, school_id, grade, section, enrolled, teacher_id)
        VALUES (${id}, ${this.schoolId}, ${input.grade}, ${input.section}, ${input.enrolled}, ${input.teacherId})`,
    );
    await this.log("class", null, input);
  }

  async updateClass(id: string, input: ClassInput) {
    const before = find(await this.classes(), id);
    if (isUnchanged(before, input)) return;
    await this.refuseDuplicateClass(
      () => this.sql`
        UPDATE school_classes SET grade = ${input.grade}, section = ${input.section}, enrolled = ${input.enrolled},
          teacher_id = ${input.teacherId}, updated_at = now()
        WHERE school_id = ${this.schoolId} AND id = ${id}`,
    );
    await this.log("class", before, { id, ...input });
  }

  /** A class with attendance is closed from `date`, keeping its records. One without any is deleted. */
  async closeClass(id: string, date: string) {
    const before = find(await this.classes(), id);
    const [used] = await this.sql`SELECT max(date)::text AS last FROM class_attendance WHERE school_id = ${this.schoolId} AND class_id = ${id}`;
    if (!used.last) await this.sql`DELETE FROM school_classes WHERE school_id = ${this.schoolId} AND id = ${id}`;
    else await this.sql`UPDATE school_classes SET closed_on = ${date}::date, updated_at = now() WHERE school_id = ${this.schoolId} AND id = ${id}`;
    await this.log("class", before, used.last ? { ...before, closedOn: date } : null);
  }

  private async refuseDuplicateClass(write: () => Promise<unknown>) {
    try {
      await write();
    } catch (error) {
      if (brokeConstraint(error, "school_classes_open_idx")) throw schoolError(409, "class_exists", "section");
      if (brokeConstraint(error, "school_classes_school_id_teacher_id_fkey")) throw schoolError(422, "invalid", "teacherId");
      throw error;
    }
  }

  // Attendance

  private attendanceQuery(from: string, to: string) {
    return this.sql`
      SELECT class_id AS "classId", date::text, enrolled, present, absent FROM class_attendance
      WHERE school_id = ${this.schoolId} AND date BETWEEN ${from}::date AND ${to}::date`;
  }
  async attendance(from: string, to: string): Promise<AttendanceRecord[]> {
    return [...(await this.attendanceQuery(from, to))] as AttendanceRecord[];
  }

  private firstAttendanceQuery() {
    return this.sql`SELECT min(date)::text AS date FROM class_attendance WHERE school_id = ${this.schoolId}`;
  }

  /** One statement saves, clears and logs every class, so the school is locked for one trip however many there are. */
  async changeAttendance(changes: AttendanceChange[]) {
    await this.sql`
      WITH change AS (
        SELECT before, after FROM jsonb_to_recordset(${JSON.stringify(changes)}::text::jsonb) AS entry(before jsonb, after jsonb)
      ), cleared AS (
        DELETE FROM class_attendance a USING change
        WHERE change.after IS NULL AND a.school_id = ${this.schoolId} AND a.class_id = (change.before->>'classId')::uuid AND a.date = (change.before->>'date')::date
      ), saved AS (
        INSERT INTO class_attendance (school_id, class_id, date, enrolled, present, absent, marked_by)
        SELECT ${this.schoolId}, record."classId", record.date, record.enrolled, record.present, record.absent, ${this.user.id}
        FROM change, jsonb_to_record(change.after) AS record("classId" uuid, date date, enrolled integer, present integer, absent integer)
        WHERE change.after IS NOT NULL
        ON CONFLICT (class_id, date) DO UPDATE SET enrolled = excluded.enrolled, present = excluded.present, absent = excluded.absent,
          marked_by = excluded.marked_by, updated_at = now()
      )
      INSERT INTO school_audit_log (school_id, user_id, user_email, subject, before, after)
      SELECT ${this.schoolId}, ${this.user.id}, ${this.user.email}, 'attendance', before, after FROM change`;
  }

  // Menu, holidays and meal stock

  private dayChangesQuery(from: string, to: string) {
    return this.sql`
      SELECT date::text, dish FROM school_days WHERE school_id = ${this.schoolId} AND date BETWEEN ${from}::date AND ${to}::date`;
  }
  async dayChanges(from: string, to: string): Promise<DayChange[]> {
    return [...(await this.dayChangesQuery(from, to))] as DayChange[];
  }

  /** undefined goes back to the plan. */
  async setDay(date: string, dish: string | null | undefined) {
    const [before] = await this.dayChanges(date, date);
    if (dish === undefined) await this.sql`DELETE FROM school_days WHERE school_id = ${this.schoolId} AND date = ${date}::date`;
    else
      await this.sql`
        INSERT INTO school_days (school_id, date, dish) VALUES (${this.schoolId}, ${date}::date, ${dish})
        ON CONFLICT (school_id, date) DO UPDATE SET dish = excluded.dish`;
    await this.log("day", before, dish === undefined ? null : { date, dish });
  }

  private normsQuery() {
    return this.sql`
      SELECT to_char(from_month, 'YYYY-MM') AS "fromMonth", norms FROM meal_norms WHERE school_id = ${this.schoolId} ORDER BY from_month`;
  }
  /** Oldest first. */
  async norms(): Promise<NormsRecord[]> {
    return withWeekOrder([...(await this.normsQuery())] as NormsRecord[]);
  }

  async setNorms(fromMonth: string, before: MealNorms, norms: MealNorms) {
    await this.sql`
      INSERT INTO meal_norms (school_id, from_month, norms) VALUES (${this.schoolId}, ${firstDateOf(fromMonth)}::date, ${JSON.stringify(norms)}::jsonb)
      ON CONFLICT (school_id, from_month) DO UPDATE SET norms = excluded.norms`;
    await this.log("norms", before, { fromMonth, ...norms });
  }

  async addStockEntry(entry: StockEntry, id: string) {
    const [known] = await this.sql`SELECT 1 FROM meal_stock_entries WHERE school_id = ${this.schoolId} AND id = ${id}`;
    if (known) return this.updateStockEntry(id, entry);
    await this.refuseDuplicateEntry(
      () => this.sql`
        INSERT INTO meal_stock_entries (id, school_id, class_group, date, kind, quantities)
        VALUES (${id}, ${this.schoolId}, ${entry.classGroup}, ${entry.date}::date, ${entry.kind}, ${JSON.stringify(entry.quantities)}::jsonb)`,
    );
    await this.log("stock", null, entry);
  }

  async updateStockEntry(id: string, entry: StockEntry) {
    const before = await this.stockEntry(id);
    if (isUnchanged(before, entry)) return;
    await this.refuseDuplicateEntry(
      () => this.sql`
        UPDATE meal_stock_entries SET class_group = ${entry.classGroup}, date = ${entry.date}::date, kind = ${entry.kind},
          quantities = ${JSON.stringify(entry.quantities)}::jsonb, updated_at = now()
        WHERE school_id = ${this.schoolId} AND id = ${id}`,
    );
    await this.log("stock", before, { id, ...entry });
  }

  async removeStockEntry(id: string) {
    const before = await this.stockEntry(id);
    await this.sql`DELETE FROM meal_stock_entries WHERE school_id = ${this.schoolId} AND id = ${id}`;
    await this.log("stock", before, null);
  }

  private async stockEntry(id: string): Promise<StockRecord> {
    const [row] = await this.sql`
      SELECT id, class_group AS "classGroup", date::text, kind, quantities FROM meal_stock_entries WHERE school_id = ${this.schoolId} AND id = ${id}`;
    if (!row) throw schoolError(404, "not_found");
    return row as StockRecord;
  }

  private async refuseDuplicateEntry(write: () => Promise<unknown>) {
    try {
      await write();
    } catch (error) {
      if (brokeConstraint(error, "meal_stock_entries_monthly_idx")) throw schoolError(409, "stock_entry_exists", "kind");
      throw error;
    }
  }
}

/** Norms saved before weeks could be chosen have no order. */
const withWeekOrder = (history: NormsRecord[]) => history.map(({ fromMonth, norms }) => ({ fromMonth, norms: { ...norms, weekOrder: norms.weekOrder ?? DEFAULT_WEEK_ORDER } }));

/** Nothing to write, and nothing for the activity log. */
const isUnchanged = <T extends object>(before: T, next: T) => Object.entries(next).every(([key, value]) => isDeepStrictEqual(before[key as keyof T], value));

function find<T extends { id: string }>(rows: T[], id: string): T {
  const row = rows.find((candidate) => candidate.id === id);
  if (!row) throw schoolError(404, "not_found");
  return row;
}
