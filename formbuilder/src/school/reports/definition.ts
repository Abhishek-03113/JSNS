import type { Report } from "../../documents/report.ts";
import { monthLabel, translator, type Language, type MessageKey, type Translate } from "../i18n.ts";
import type { School, SchoolRecords } from "../store.ts";

export type ReportPeriod = "date" | "month" | "year" | "now";
export interface ReportContext {
  records: SchoolRecords;
  school: School;
  language: Language;
  t: Translate;
}
/** One kind of report. Adding it to the registry in catalog.ts is all it takes to offer it in every format. */
export interface ReportDefinition {
  title: MessageKey;
  category: "attendance" | "meals" | "school";
  period: ReportPeriod;
  /** `period` is a date, month or academic year, as the definition asks for. */
  build(context: ReportContext, period: string): Promise<Report[]>;
}

/** What a menu of reports needs to know. */
export type ReportListing = Pick<ReportDefinition, "title" | "category" | "period"> & { name: string };

export async function reportContext(records: SchoolRecords, language: Language): Promise<ReportContext> {
  return { records, school: await records.school(), language, t: translator(language) };
}

/** School name and place, as every report is headed. */
export function schoolDetails({ school, t }: ReportContext): string[] {
  const { cluster, block, district } = school.profile;
  const place = (
    [
      ["school.cluster", cluster],
      ["school.block", block],
      ["school.district", district],
    ] as const
  )
    .filter(([, value]) => value)
    .map(([label, value]) => `${t(label)} - ${value}`);
  return [school.name, place.join(", ")].filter(Boolean);
}
export const monthDetail = ({ t, language }: ReportContext, month: string) => `${t("attendance.month")} - ${monthLabel(language, month)}`;

export async function headmasterSignature({ records, t }: ReportContext): Promise<string> {
  const headmaster = (await records.staff()).find((member) => member.role === "headmaster");
  return [t("report.headmasterSign"), headmaster?.name].filter(Boolean).join("\n");
}
