import { CLASS_GROUP_KEYS, classGroupOf } from "../attendance.ts";
import { academicYearOf, formatDate, today } from "../calendar.ts";
import { FACILITY_NAMES, PROFILE_FIELDS } from "../profile.ts";
import { headmasterSignature, type ReportDefinition } from "./definition.ts";

export const schoolProfile: ReportDefinition = {
  title: "report.schoolProfile",
  category: "school",
  period: "now",
  async build(context) {
    const { t, school, records } = context;
    const classes = (await records.classes()).filter((schoolClass) => !schoolClass.closedOn);
    const staff = await records.staff();
    const names = new Map(staff.map((member) => [member.id, member.name]));
    const enrolled = (list: typeof classes) => list.reduce((sum, schoolClass) => sum + schoolClass.enrolled, 0);
    const facilityValue = (value: number | boolean | string | null) => (value === null ? t("state.notFilled") : typeof value === "boolean" ? t(value ? "state.yes" : "state.no") : value);
    return [
      {
        title: t("report.schoolProfile"),
        details: [school.name, `${t("school.academicYear")} - ${academicYearOf(today())}`, `${t("attendance.date")} - ${formatDate(today())}`],
        landscape: false,
        sections: [
          { kind: "facts", heading: t("nav.profile"), facts: PROFILE_FIELDS.map((field) => ({ label: t(`school.${field}`), value: school.profile[field] || t("state.notFilled") })) },
          {
            kind: "table",
            heading: t("nav.classes"),
            columns: [
              { label: t("class.class"), width: 24 },
              { label: t("class.section"), width: 12 },
              { label: t("class.teacher"), width: 30 },
              { label: t("class.enrolled"), width: 12, align: "right" },
            ],
            rows: [
              ...classes.map((schoolClass) => ({ cells: [String(schoolClass.grade), schoolClass.section, names.get(schoolClass.teacherId ?? "") ?? "", schoolClass.enrolled] })),
              ...CLASS_GROUP_KEYS.map((group) => ({ cells: [t(`attendance.${group}`), "", "", enrolled(classes.filter((schoolClass) => classGroupOf(schoolClass.grade) === group))], isTotal: true })),
              { cells: [t("class.total"), "", "", enrolled(classes)], isTotal: true },
            ],
          },
          {
            kind: "table",
            heading: t("nav.staff"),
            columns: [
              { label: t("staff.name"), width: 28 },
              { label: t("staff.role"), width: 16 },
              { label: t("staff.designation"), width: 20 },
              { label: t("staff.subjects"), width: 20 },
              { label: t("staff.responsibilities"), width: 24 },
              { label: t("staff.phone"), width: 16 },
            ],
            rows: staff.map((member) => ({ cells: [member.name, t(`staff.${member.role}`), member.designation, member.subjects, member.responsibilities, member.phone] })),
          },
          { kind: "facts", heading: t("nav.facilities"), facts: FACILITY_NAMES.map((name) => ({ label: t(`facility.${name}`), value: facilityValue(school.facilities[name]) })) },
        ],
        signatures: [await headmasterSignature(context)],
      },
    ];
  },
};
