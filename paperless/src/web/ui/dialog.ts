/* Dialogs: centred on wide screens, a sheet from the bottom on phones. The browser keeps the keyboard inside and gives it back on closing. */
import { words } from "../lib/language.ts";
import { button, iconButton } from "./button.ts";
import { box, el, type Content } from "./dom.ts";

const CLOSING_MS = 160;
let count = 0;

export interface Dialog {
  close(): void;
  /** Replaces what the dialog holds, such as when something has loaded. */
  fill(...content: Content[]): void;
}
export function openDialog(input: { title: string; content?: Content[]; actions?: (dialog: Dialog) => Content[]; isWide?: boolean; onClose?: () => void }): Dialog {
  const element = el("dialog", input.isWide ? "dialog wide" : "dialog");
  const title = el("h2", undefined, input.title);
  title.id = `dialog-${++count}`;
  element.setAttribute("aria-labelledby", title.id);
  const body = box("dialog-body");
  const dialog: Dialog = {
    close() {
      if (element.classList.contains("closing")) return;
      element.classList.add("closing");
      const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
      setTimeout(() => element.close(), isStill ? 0 : CLOSING_MS);
    },
    fill: (...content) => body.replaceChildren(...box("", ...content).childNodes),
  };
  dialog.fill(...(input.content ?? []));
  element.append(box("dialog-head", title, iconButton("close", words()("action.closeDialog"), dialog.close)), body);
  const actions = input.actions?.(dialog);
  if (actions) element.append(box("dialog-foot", ...actions));
  element.oncancel = (event) => {
    event.preventDefault();
    dialog.close();
  };
  element.onclick = (event) => event.target === element && dialog.close();
  element.onclose = () => {
    element.remove();
    input.onClose?.();
  };
  document.body.append(element);
  element.showModal();
  return dialog;
}

/** Asks before something that can't be undone. */
export function confirmDialog(input: { title: string; text: string; confirm: string }): Promise<boolean> {
  return new Promise((resolve) => {
    let isConfirmed = false;
    openDialog({
      title: input.title,
      content: [el("p", undefined, input.text)],
      onClose: () => resolve(isConfirmed),
      actions: (dialog) => [
        button(words()("action.cancel"), dialog.close),
        button(input.confirm, () => {
          isConfirmed = true;
          dialog.close();
        }, { variant: "danger" }),
      ],
    });
  });
}
