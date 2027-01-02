/* Pieces pages are put together from. */
import { button, linkTo } from "./button.ts";
import { box, el, nest, row, type Content } from "./dom.ts";

export function panel(title?: string, ...content: Content[]): HTMLElement {
  return nest(el("section", "panel section"), title ? el("h2", undefined, title) : null, ...content);
}
export const pageHead = (title: string, ...actions: Content[]) => box("page-head", el("h1", "page-title", title), actions.length ? row(...actions) : null);
/** A heading or sentence on the left and what belongs to it on the right. */
export const headRow = (...content: Content[]) => box("field-head", ...content);
export const sectionTitle = (text: string) => el("h2", "section-title", text);
export const hint = (text: string) => el("p", "hint", text);
export const chip = (text: string, tone: "" | "warn" | "done" = "") => el("span", `chip ${tone}`.trim(), text);
export const split = (main: Content[], side: Content[]) => box("split", box("main", ...main), box("side", ...side));

/** A label on the left and its figure on the right. */
export function fact(label: string, value: string | HTMLElement): HTMLElement {
  return box("fact", el("span", undefined, label), nest(el("span"), value));
}
/** One line of a list: a name with a quieter line under it, then its actions. */
export function itemRow(name: string, detail: string, ...actions: Content[]): HTMLElement {
  return box("item-row", box("grow", el("b", undefined, name), detail ? hint(detail) : null), ...actions);
}
/** A part that opens on request. */
export function disclosure(summary: string, ...content: Content[]): HTMLDetailsElement {
  return nest(el("details", "more plain"), el("summary", undefined, summary), ...content);
}

export interface Tab {
  key: string;
  label: string;
  /** Goes to an address. Without one, `onPick` is called. */
  href?: string;
}
export function tabs(label: string, options: Tab[], current: string, onPick?: (key: string) => void): HTMLElement {
  const bar = el(onPick ? "div" : "nav", "tabs");
  if (onPick) bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", label);
  for (const option of options) {
    const isCurrent = option.key === current;
    if (option.href) {
      const link = linkTo(option.label, option.href, { variant: "tab" });
      if (isCurrent) link.setAttribute("aria-current", "page");
      bar.append(link);
    } else bar.append(button(option.label, () => onPick?.(option.key), { variant: "tab", isPressed: isCurrent, key: `tab ${option.key}` }));
  }
  return bar;
}

/** One of several choices, each with a line of explanation. */
export function choice(input: { group: string; value: string; label: string; hint?: string; isChecked: boolean; onPick: () => void }): HTMLElement {
  const control = el("input");
  Object.assign(control, { type: "radio", name: input.group, checked: input.isChecked, onchange: input.onPick });
  control.dataset.key = `${input.group} ${input.value}`;
  return nest(el("label", "choice"), control, nest(el("span", undefined, input.label), input.hint ? el("small", undefined, input.hint) : null));
}
