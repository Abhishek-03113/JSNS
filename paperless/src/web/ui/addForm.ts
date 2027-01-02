import { button } from "./button.ts";
import { box } from "./dom.ts";

/** A button that turns into a form, and back when cancelled. */
export function addForm(label: string, formFor: (onCancel: () => void) => HTMLFormElement): HTMLElement {
  const slot = box("");
  const close = () => slot.replaceChildren(button(label, open));
  const open = () => {
    slot.replaceChildren(formFor(close));
    slot.querySelector<HTMLElement>("input, select")?.focus();
  };
  close();
  return slot;
}
