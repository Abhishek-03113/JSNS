/* The reader's language, remembered on this device. */
import type { Language, MessageKey, Translate } from "../../school/i18n.ts";

const KEY = "school.language";
export const storedLanguage = (): Language => (localStorage.getItem(KEY) === "en" ? "en" : "mr");
export const storeLanguage = (language: Language) => localStorage.setItem(KEY, language);

export function showMessages(root: ParentNode, t: Translate) {
  for (const node of root.querySelectorAll<HTMLElement>("[data-message]")) node.textContent = t(node.dataset.message as MessageKey);
}

/** Puts the page's fixed wording and its language switch into the chosen language. */
export function showLanguage(language: Language, t: Translate) {
  document.documentElement.lang = language;
  showMessages(document, t);
  for (const node of document.querySelectorAll<HTMLElement>("[data-language]")) node.setAttribute("aria-pressed", String(node.dataset.language === language));
}
