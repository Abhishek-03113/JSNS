/* The month's days with attendance still to fill, each opening that day. */
import { firstDateOf, lastDateOf } from "../../school/calendar.ts";
import { dayLabel } from "../../school/i18n.ts";
import type { AttendanceView } from "../../school/service.ts";
import { linkTo } from "../ui/button.ts";
import { box, el } from "../ui/dom.ts";
import { classLabel, type SchoolPage } from "./page.ts";

/** More than these are only counted. */
const LISTED = 6;

export async function pendingDays({ t, language, shown, classes, get, willShow }: SchoolPage): Promise<HTMLElement | null> {
  const { days, records } = await get<AttendanceView>(`/attendance?from=${firstDateOf(shown.month)}&to=${lastDateOf(shown.month)}`);
  const marked = new Set(records.map((record) => `${record.date} ${record.classId}`));
  const pending = days.filter(({ isDue, totals: { school } }) => isDue && school.markedClasses < school.expectedClasses);
  if (!pending.length) return null;
  const links = pending.slice(0, LISTED).map(({ date, totals }) => {
    const left = classes.filter((schoolClass) => (!schoolClass.closedOn || schoolClass.closedOn > date) && !marked.has(`${date} ${schoolClass.id}`));
    const which = totals.school.markedClasses ? `${t("class.class")} ${left.map(classLabel).join(", ")}` : t("meals.allClasses");
    const link = linkTo(`${dayLabel(language, date)} (${which})`, "/school");
    // Today opens at the day on show.
    link.onclick = () => willShow({ date });
    return link;
  });
  const more = pending.length - links.length;
  return box("warn-line pending", el("span", undefined, t("meals.attendanceHint")), ...links, more > 0 && el("span", undefined, `+${more}`));
}
