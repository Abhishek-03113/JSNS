/* Making and replacing elements. Everything on screen is built with these. */

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  if (text != null) element.textContent = text;
  return element;
}

export type Content = Node | string | null | undefined | false;
const isShown = (content: Content): content is Node | string => content !== null && content !== undefined && content !== false && content !== "";

/** Any element with children. Empty ones are left out, so a condition can sit in the list. */
export function nest<E extends HTMLElement>(parent: E, ...content: Content[]): E {
  parent.append(...content.filter(isShown));
  return parent;
}
export const box = (cls: string, ...content: Content[]) => nest(el("div", cls), ...content);
export const row = (...content: Content[]) => box("row", ...content);

/** Replaces what an element shows, keeping the keyboard on the control with the same `data-key`. */
export function show(host: HTMLElement, ...content: Content[]) {
  const before = document.activeElement as HTMLElement | null;
  const key = host.contains(before) ? before?.dataset.key : undefined;
  const caret = before instanceof HTMLInputElement && before.type === "text" ? before.selectionStart : null;
  host.replaceChildren(...content.filter(isShown));
  if (!key) return;
  const after = host.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
  after?.focus({ preventScroll: true });
  if (caret !== null && after instanceof HTMLInputElement) after.setSelectionRange(caret, caret);
}

/** Plays a one-off animation class from motion.css. */
export function animate(element: HTMLElement, cls: string) {
  element.classList.remove(cls);
  void element.offsetWidth;
  element.classList.add(cls);
  const end = (event: Event) => {
    // Animations inside it end here too.
    if (event.target !== element) return;
    element.classList.remove(cls);
    element.removeEventListener("animationend", end);
  };
  element.addEventListener("animationend", end);
}

/** Puts a worked-out figure on screen, with a short highlight when it replaces another one. */
export function setFigure(element: HTMLElement, text: string) {
  const before = element.textContent;
  if (before === text) return;
  element.textContent = text;
  if (before && element.isConnected) animate(element, "flash");
}
