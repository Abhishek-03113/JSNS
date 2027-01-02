/* Forms described by a list of fields, so every section asks for and checks things the same way. */
import { DraftStore } from "../lib/drafts.ts";
import { errorField, errorText } from "../lib/errors.ts";
import { words } from "../lib/language.ts";
import { button } from "./button.ts";
import { box, el, nest, type Content } from "./dom.ts";
import { selectInput, type Option } from "./field.ts";
import { toast } from "./toast.ts";

export type FieldValue = string | number | boolean | null;
export interface Field {
  name: string;
  label: string;
  kind: "text" | "longText" | "number" | "phone" | "email" | "select" | "yesNo";
  options?: Option[];
  hint?: string;
  isRequired?: boolean;
}
export type FormValues = Record<string, FieldValue>;
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** What was typed in a form, as text, by field. */
const drafts = new DraftStore<Record<string, string>>("form");

const asText = (field: Field, value: FieldValue) => (field.kind === "yesNo" ? (value === true ? "yes" : value === false ? "no" : "") : String(value ?? ""));

function createControl(field: Field): Control {
  const t = words();
  if (field.kind === "select") return selectInput(field.options ?? [], "");
  if (field.kind === "yesNo") {
    return selectInput([{ value: "", label: t("state.notFilled") }, { value: "yes", label: t("state.yes") }, { value: "no", label: t("state.no") }], "");
  }
  if (field.kind === "longText") {
    const area = el("textarea");
    area.rows = 3;
    return area;
  }
  const input = el("input");
  input.type = field.kind === "phone" ? "tel" : field.kind;
  if (field.kind === "number") Object.assign(input, { min: "0", step: "1", inputMode: "numeric" });
  return input;
}

function readControl(field: Field, control: Control): FieldValue {
  const text = control.value.trim();
  if (field.kind === "number") return text === "" ? null : Number(text);
  if (field.kind === "yesNo") return text === "" ? null : text === "yes";
  return text;
}

/** `draftKey` names the form, so what is typed in it survives a refresh. */
export function createForm(input: { draftKey: string; fields: Field[]; values?: FormValues; submitLabel: string; onSubmit: (values: FormValues) => Promise<void>; onCancel?: () => void }): HTMLFormElement {
  const { fields, values = {}, draftKey } = input;
  const t = words();
  const form = el("form", "form-grid");
  form.noValidate = true;
  const typed = drafts.get(draftKey);
  const controls = new Map<string, { control: Control; message: HTMLElement }>();

  for (const field of fields) {
    const control = createControl(field);
    control.id = `field-${crypto.randomUUID()}`;
    control.dataset.key = `${draftKey} ${field.name}`;
    const saved = asText(field, values[field.name] ?? null);
    const first = field.options?.[0]?.value ?? "";
    control.value = typed?.[field.name] ?? (saved || (field.kind === "select" ? first : ""));
    const label = el("label", undefined, field.label);
    label.htmlFor = control.id;
    const message = el("span", "field-error");
    message.id = `${control.id}-error`;
    message.setAttribute("role", "alert");
    control.setAttribute("aria-describedby", message.id);
    if (field.isRequired) control.setAttribute("aria-required", "true");
    controls.set(field.name, { control, message });
    form.append(box(field.kind === "longText" ? "field wide" : "field", label, control, field.hint ? el("span", "hint", field.hint) : null, message));
  }

  const submit = button(input.submitLabel, () => {}, { variant: "primary" });
  submit.type = "submit";
  const actions: Content[] = [submit];
  if (input.onCancel) {
    actions.push(
      button(t("action.cancel"), () => {
        drafts.delete(draftKey);
        input.onCancel!();
      }),
    );
  }
  nest(form, box("row wide", ...actions));

  form.oninput = () => drafts.set(draftKey, Object.fromEntries([...controls].map(([name, { control }]) => [name, control.value])));
  const showError = (name: string, text: string): boolean => {
    const found = controls.get(name);
    if (!found) return false;
    found.message.textContent = text;
    found.control.setAttribute("aria-invalid", "true");
    found.control.focus();
    return true;
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    for (const { control, message } of controls.values()) {
      message.textContent = "";
      control.removeAttribute("aria-invalid");
    }
    const entered: FormValues = Object.fromEntries(fields.map((field) => [field.name, readControl(field, controls.get(field.name)!.control)]));
    const missing = fields.find((field) => field.isRequired && (entered[field.name] === null || entered[field.name] === ""));
    if (missing) return void showError(missing.name, t("error.required"));
    submit.disabled = true;
    submit.setAttribute("aria-busy", "true");
    const sent = drafts.get(draftKey);
    drafts.delete(draftKey);
    try {
      await input.onSubmit(entered);
    } catch (error) {
      if (sent) drafts.set(draftKey, sent);
      if (!showError(errorField(error) ?? "", errorText(error))) toast(errorText(error));
    } finally {
      submit.disabled = false;
      submit.removeAttribute("aria-busy");
    }
  };
  return form;
}
