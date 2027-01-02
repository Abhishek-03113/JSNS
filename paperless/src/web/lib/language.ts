/* The reader's language, remembered on this device. */
import { APP_NAME } from "../../brand.ts";
import { translator, type Language, type MessageKey, type Translate } from "../../school/i18n.ts";

const KEY = "school.language";
export const storedLanguage = (): Language => (localStorage.getItem(KEY) === "en" ? "en" : "mr");
export const storeLanguage = (language: Language) => localStorage.setItem(KEY, language);
/** The wording in the language now chosen. */
export const words = (): Translate => translator(storedLanguage());

/** Puts the page's fixed wording and its language switch into the chosen language. */
export function showLanguage(language: Language, t: Translate) {
  document.documentElement.lang = language;
  const title = document.body.dataset.title;
  if (title) document.title = `${t(title as MessageKey)} · ${APP_NAME}`;
  for (const node of document.querySelectorAll<HTMLElement>("[data-message]")) node.textContent = t(node.dataset.message as MessageKey);
  for (const node of document.querySelectorAll<HTMLElement>("[data-label-message]")) node.setAttribute("aria-label", t(node.dataset.labelMessage as MessageKey));
  for (const node of document.querySelectorAll<HTMLElement>("[data-language]")) node.setAttribute("aria-pressed", String(node.dataset.language === language));
}

/** "4 Jan 2027", in the reader's own time zone. */
export const shortDate = (time: string) => new Date(time).toLocaleDateString(storedLanguage() === "en" ? "en-IN" : "mr-IN-u-nu-latn", { day: "numeric", month: "short", year: "numeric" });
