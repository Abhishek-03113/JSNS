/* Forms described by a list of fields, so every section asks for and checks things the same way. */
import { el, toast } from "../lib/ui.ts";
import type { Translate } from "../../school/i18n.ts";
import { disclosure, errorField, errorText, selectInput } from "./page.ts";

export type FieldValue = string | number | boolean | null;
export interface Field {
  name: string;
  label: string;
  kind: "text" | "longText" | "number" | "phone" | "email" | "date" | "select" | "yesNo";
  options?: { value: string; label: string }[];
  hint?: string;
  isRequired?: boolean;
  /** Kept under `moreLabel` until asked for. */
  isMore?: boolean;
  /** Smallest step of a number field; whole numbers when left out. */
  step?: string;
}
export type FormValues = Record<string, FieldValue>;

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function createControl(field: Field, value: FieldValue, t: Translate): Control {
  switch (field.kind) {
    case "select":
      return selectInput(field.options ?? [], String(value ?? ""));
    case "yesNo":
      return selectInput(
        [
          { value: "", label: t("state.notFilled") },
          { value: "yes", label: t("state.yes") },
          { value: "no", label: t("state.no") },
        ],
        value === true ? "yes" : value === false ? "no" : "",
      );
    case "longText": {
      const area = el("textarea");
      area.rows = 3;
      area.value = String(value ?? "");
      return area;
    }
    default: {
      const input = el("input");
      input.type = field.kind === "phone" ? "tel" : field.kind;
      if (field.kind === "number") {
        input.min = "0";
        input.step = field.step ?? "1";
        input.inputMode = field.step ? "decimal" : "numeric";
      }
      input.value = String(value ?? "");
      return input;
    }
  }
}

function readControl(field: Field, control: Control): FieldValue {
  const text = control.value.trim();
  if (field.kind === "number") return text === "" ? null : Number(text);
  if (field.kind === "yesNo") return text === "" ? null : text === "yes";
  return text;
}

export function createForm(input: { fields: Field[]; values?: FormValues; t: Translate; submitLabel: string; moreLabel?: string; onSubmit: (values: FormValues) => Promise<void>; onCancel?: () => void }): HTMLFormElement {
  const { fields, values = {}, t } = input;
  const form = el("form", "form-grid");
  form.noValidate = true;
  const controls = new Map<string, { control: Control; message: HTMLElement }>();
  const more = el("div", "form-grid");
  for (const field of fields) {
    const wrap = el("div", "field" + (field.kind === "longText" ? " wide" : ""));
    const control = createControl(field, values[field.name] ?? null, t);
    control.id = `field-${crypto.randomUUID()}`;
    const label = el("label", undefined, field.label);
    label.htmlFor = control.id;
    const message = el("span", "field-error");
    message.id = control.id + "-error";
    message.setAttribute("role", "alert");
    control.setAttribute("aria-describedby", message.id);
    wrap.append(label, control);
    if (field.hint) wrap.append(el("span", "hint", field.hint));
    wrap.append(message);
    controls.set(field.name, { control, message });
    (field.isMore ? more : form).append(wrap);
  }
  if (more.childElementCount) {
    const box = disclosure(input.moreLabel ?? "", more);
    box.classList.add("wide");
    form.append(box);
  }
  const foot = el("div", "row wide");
  const submit = el("button", "btn btn-primary", input.submitLabel);
  submit.type = "submit";
  foot.append(submit);
  if (input.onCancel) {
    const cancel = el("button", "btn btn-secondary", t("action.cancel"));
    cancel.type = "button";
    cancel.onclick = input.onCancel;
    foot.append(cancel);
  }
  form.append(foot);

  const showError = (name: string, text: string): boolean => {
    const entry = controls.get(name);
    if (!entry) return false;
    entry.message.textContent = text;
    entry.control.setAttribute("aria-invalid", "true");
    entry.control.closest("details")?.setAttribute("open", "");
    entry.control.focus();
    return true;
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    for (const { control, message } of controls.values()) {
      message.textContent = "";
      control.removeAttribute("aria-invalid");
    }
    const entered: FormValues = Object.fromEntries(fields.map((field) => [field.name, readControl(field, controls.get(field.name)!.control)]));
    const missing = fields.find((field) => field.isRequired && (entered[field.name] === null || entered[field.name] === ""));
    if (missing) return void showError(missing.name, t("error.required"));
    submit.disabled = true;
    try {
      await input.onSubmit(entered);
    } catch (error) {
      if (!showError(errorField(error) ?? "", errorText(error, t))) toast(errorText(error, t));
    } finally {
      submit.disabled = false;
    }
  };
  return form;
}
