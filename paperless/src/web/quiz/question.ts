/* A question as it is shown before a form is made and after. */
import { words } from "../lib/language.ts";
import { box, el, nest, type Content } from "../ui/dom.ts";
import { tick } from "../ui/icons.ts";
import { chip } from "../ui/layout.ts";

export const sectionRow = (title: string, help?: string) => box("sec-row", el("h3", undefined, title), help ? el("p", undefined, help) : null);

export function questionCard(number: number, isFlagged: boolean, head: Content[], ...content: Content[]): HTMLElement {
  return nest(el("article", `q${isFlagged ? " flagged" : ""}`), box("q-head", el("span", "q-num", String(number)), el("span", "spacer"), ...head), ...content);
}
export function questionText(text: string, underlined?: string): Content[] {
  const word = underlined ? nest(el("p", "q-word", `${words()("quiz.underlined")}: `), el("b", undefined, underlined)) : null;
  return [el("p", "q-text", text), word];
}
/** An option inside a button when it can be picked, or a plain box. */
export function optionRow<E extends HTMLElement>(holder: E, label: string, text: string, isCorrect: boolean): E {
  holder.classList.add("opt");
  holder.classList.toggle("is-correct", isCorrect);
  return nest(holder, el("span", "lbl", label), el("span", "otext", text), tick(isCorrect));
}
export const noAnswerChip = () => chip(words()("quiz.flag.noanswer"), "warn");
