/* Buttons and links that look like them. */
import { el } from "./dom.ts";
import { icon, type Icon } from "./icons.ts";

const VARIANTS = { primary: "btn btn-primary", secondary: "btn btn-secondary", danger: "btn btn-danger", link: "link", quiet: "text-btn", tab: "tab", plain: "" } as const;
export type Variant = keyof typeof VARIANTS;
export interface ButtonOptions {
  variant?: Variant;
  /** Finds the control again after a redraw, to keep the keyboard on it. */
  key?: string;
  /** Said by screen readers in place of the label. */
  describe?: string;
  isDisabled?: boolean;
  isPressed?: boolean;
}

export function button(label: string, onClick: (self: HTMLButtonElement) => void, options: ButtonOptions = {}): HTMLButtonElement {
  const control = el("button", VARIANTS[options.variant ?? "secondary"], label);
  control.type = "button";
  control.onclick = () => onClick(control);
  control.disabled = options.isDisabled ?? false;
  if (options.key) control.dataset.key = options.key;
  if (options.describe) control.setAttribute("aria-label", options.describe);
  if (options.isPressed !== undefined) control.setAttribute("aria-pressed", String(options.isPressed));
  return control;
}

export function linkTo(label: string, href: string, options: Pick<ButtonOptions, "variant" | "describe"> & { isNewTab?: boolean } = {}): HTMLAnchorElement {
  const link = el("a", VARIANTS[options.variant ?? "link"], label);
  link.href = href;
  if (options.describe) link.setAttribute("aria-label", options.describe);
  if (options.isNewTab) {
    link.target = "_blank";
    link.rel = "noopener";
  }
  return link;
}

export function iconButton(name: Icon, label: string, onClick: () => void): HTMLButtonElement {
  const control = button("", onClick, { variant: "plain", describe: label });
  control.className = "icon-btn";
  control.title = label;
  control.append(icon(name));
  return control;
}
export function iconLink(name: Icon, label: string, href: string): HTMLAnchorElement {
  const link = linkTo("", href, { variant: "plain", describe: label, isNewTab: true });
  link.className = "icon-btn";
  link.title = label;
  link.append(icon(name));
  return link;
}
