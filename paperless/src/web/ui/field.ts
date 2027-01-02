/* Single controls. `isReady` marks one that comes filled: it is shown in grey, and white boxes are left for the user. */
import { el, nest } from "./dom.ts";

interface ControlOptions {
  key?: string;
  describe?: string;
  isReady?: boolean;
}
function dress<E extends HTMLElement>(control: E, { key, describe, isReady }: ControlOptions): E {
  if (key) control.dataset.key = key;
  if (describe) control.setAttribute("aria-label", describe);
  if (isReady) control.classList.add("ready");
  return control;
}

/** A labelled control in a row of filters. */
export const labelled = (label: string, control: HTMLElement) => nest(el("label", "filter"), el("span", "stat-label", label), control);
/** A labelled control in a form. */
export const field = (label: string, control: HTMLElement) => nest(el("label", "field"), el("span", "stat-label", label), control);

export function textInput(value: string, onInput: (value: string) => void, options: ControlOptions & { maxLength?: number; type?: "text" | "search" } = {}): HTMLInputElement {
  const control = el("input", "input");
  control.type = options.type ?? "text";
  control.value = value;
  if (options.maxLength) control.maxLength = options.maxLength;
  control.oninput = () => onInput(control.value);
  return dress(control, options);
}

/** A box for a number, kept as typed. Turning the mouse wheel over it scrolls the page and never changes it. */
export function numberInput(value: string | number, onInput: (value: string) => void, options: ControlOptions & { isWhole?: boolean; min?: number } = {}): HTMLInputElement {
  const control = el("input", "input count");
  Object.assign(control, { type: "number", inputMode: options.isWhole ? "numeric" : "decimal", min: String(options.min ?? 0), step: options.isWhole ? "1" : "any", value: String(value) });
  control.oninput = () => onInput(control.value);
  control.onwheel = () => control.blur();
  control.onfocus = () => control.select();
  return dress(control, options);
}

export function dateInput(value: string, onChange: (value: string) => void, options: ControlOptions & { type?: "date" | "month"; min?: string; max?: string } = {}): HTMLInputElement {
  const control = el("input", "input");
  Object.assign(control, { type: options.type ?? "date", min: options.min ?? "", max: options.max ?? "", value });
  control.onchange = () => control.value && onChange(control.value);
  return dress(control, options);
}

export interface Option {
  value: string;
  label: string;
}
export function selectInput(options: Option[], value: string, onChange?: (value: string) => void, look: ControlOptions = {}): HTMLSelectElement {
  const control = el("select", "input");
  for (const option of options) control.append(new Option(option.label, option.value, false, option.value === value));
  if (onChange) control.onchange = () => onChange(control.value);
  return dress(control, look);
}

export function checkbox(label: string, isChecked: boolean, options: ControlOptions = {}): { element: HTMLElement; input: HTMLInputElement } {
  const input = dress(el("input"), options);
  input.type = "checkbox";
  input.checked = isChecked;
  return { element: nest(el("label", "check"), input, el("span", undefined, label)), input };
}
