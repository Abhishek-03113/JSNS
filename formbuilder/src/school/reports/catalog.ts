/** The reports on offer. The API, the exports and the Reports page all work from this list. */
import { classAttendance, dailyAttendance, monthlyAttendance, yearlyAttendance } from "./attendance.ts";
import type { ReportDefinition } from "./definition.ts";
import { formB, mealRegister, mealSummary, riceBook, tasteRegister } from "./meals.ts";
import { schoolProfile } from "./profile.ts";

export const REPORTS: Record<string, ReportDefinition> = {
  "daily-attendance": dailyAttendance,
  "monthly-attendance": monthlyAttendance,
  "class-attendance": classAttendance,
  "yearly-attendance": yearlyAttendance,
  "meal-register": mealRegister,
  "rice-book": riceBook,
  "meal-summary": mealSummary,
  "form-b": formB,
  "taste-register": tasteRegister,
  "school-profile": schoolProfile,
};
