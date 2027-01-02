/** Every word the school pages and reports show, in English and Marathi. The compiler checks that neither misses a key. */
import type { ClassGroupKey } from "./attendance.ts";
import { daily } from "./messages/daily.ts";
import { errors } from "./messages/errors.ts";
import { landing } from "./messages/landing.ts";
import { meals } from "./messages/meals.ts";
import { quizzes } from "./messages/quizzes.ts";
import { reports } from "./messages/reports.ts";
import { school } from "./messages/school.ts";
import { setup } from "./messages/setup.ts";
import { shell } from "./messages/shell.ts";

export const LANGUAGES = ["mr", "en"] as const;
export type Language = (typeof LANGUAGES)[number];

/** In one file per area under messages/. */
const MESSAGES = { ...shell, ...landing, ...errors, ...setup, ...daily, ...meals, ...school, ...reports, ...quizzes } as const;

export type MessageKey = keyof typeof MESSAGES;
export const hasMessage = (key: string): key is MessageKey => Object.hasOwn(MESSAGES, key);

export function translate(language: Language, key: MessageKey, values: Record<string, string | number> = {}): string {
  return MESSAGES[key][language === "en" ? 0 : 1].replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
}
export type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;
export const translator = (language: Language): Translate => (key, values) => translate(language, key, values);

const MONTHS: Record<Language, string[]> = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  mr: ["जानेवारी", "फेब्रुवारी", "मार्च", "एप्रिल", "मे", "जून", "जुलै", "ऑगस्ट", "सप्टेंबर", "ऑक्टोबर", "नोव्हेंबर", "डिसेंबर"],
};
const WEEKDAYS: Record<Language, string[]> = {
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  mr: ["रविवार", "सोमवार", "मंगळवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"],
};
const SHORT_WEEKDAYS: Record<Language, string[]> = {
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  mr: ["रवि", "सोम", "मंगळ", "बुध", "गुरु", "शुक्र", "शनि"],
};
/** 0 is Sunday. */
export const shortWeekdayLabel = (language: Language, weekday: number) => SHORT_WEEKDAYS[language][weekday]!;
/** "4 January" */
export const dayLabel = (language: Language, date: string) => `${Number(date.slice(8))} ${MONTHS[language][Number(date.slice(5, 7)) - 1]}`;
/** "January" */
export const monthName = (language: Language, month: string) => MONTHS[language][Number(month.slice(5, 7)) - 1]!;
export const monthLabel = (language: Language, month: string) => `${MONTHS[language][Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
/** 0 is Sunday. */
export const weekdayLabel = (language: Language, weekday: number) => WEEKDAYS[language][weekday]!;

const GROUP_NAMES: Record<ClassGroupKey, Record<Language, string>> = {
  "1-5": { en: "Classes 1 to 5", mr: "इयत्ता पहिली ते पाचवी" },
  "6-8": { en: "Classes 6 to 8", mr: "इयत्ता सहावी ते आठवी" },
};
/** As written at the head of a register. */
export const classGroupLabel = (language: Language, group: ClassGroupKey) => GROUP_NAMES[group][language];
