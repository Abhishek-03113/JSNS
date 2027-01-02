/* Running an action from a control, and the bar that says whether anything is unsaved. */
import { isTemporary } from "../lib/api.ts";
import { errorText } from "../lib/errors.ts";
import { words } from "../lib/language.ts";
import { button } from "./button.ts";
import { box, el, type Content } from "./dom.ts";
import { toast } from "./toast.ts";

/** Runs one action at a time. A failure is shown, with a way to try again when that could help. */
export async function run(control: HTMLButtonElement | HTMLSelectElement | HTMLInputElement, action: () => Promise<void>): Promise<boolean> {
  if (control.getAttribute("aria-busy") === "true") return false;
  control.setAttribute("aria-busy", "true");
  control.disabled = true;
  try {
    await action();
    return true;
  } catch (error) {
    toast(errorText(error), "problem", isTemporary(error) ? { label: words()("action.retry"), run: () => void run(control, action) } : undefined);
    return false;
  } finally {
    control.removeAttribute("aria-busy");
    control.disabled = false;
  }
}

export interface SaveBar {
  element: HTMLElement;
  /** Called on every change. `note` says what would be saved, or why it can't be. */
  update(state: { isDirty: boolean; isBlocked?: boolean; note?: string }): void;
}
/**
 * Stays at the foot of the screen. What failed to save stays typed, and the same button tries again.
 * `onSave` returns false when a check on the page refused it.
 */
export function saveBar(input: { label: string; onSave: () => Promise<void | false>; before?: Content[]; after?: Content[]; isFloating?: boolean }): SaveBar {
  const t = words();
  const state = el("span", "save-state hint");
  state.setAttribute("role", "status");
  const element = box(input.isFloating ? "save-bar floating" : "save-bar");
  let current: { isDirty: boolean; isBlocked?: boolean; note?: string } = { isDirty: false };
  const draw = () => {
    if (element.dataset.state === "saving") return;
    save.disabled = !current.isDirty || (current.isBlocked ?? false);
    element.dataset.state = current.isDirty ? "unsaved" : "idle";
    state.textContent = current.note ?? (current.isDirty ? t("state.unsaved") : "");
  };
  const save = button(
    input.label,
    async () => {
      if (element.dataset.state === "saving") return;
      element.dataset.state = "saving";
      save.setAttribute("aria-busy", "true");
      state.textContent = t("action.saving");
      let failure: unknown = null;
      try {
        await input.onSave();
      } catch (error) {
        failure = error;
      }
      save.removeAttribute("aria-busy");
      element.dataset.state = "";
      draw();
      if (!failure) return;
      element.dataset.state = "failed";
      state.textContent = `${t("state.notSaved")} ${errorText(failure)}`;
    },
    { variant: "primary", key: "save" },
  );
  element.append(...box("", ...(input.before ?? []), save, ...(input.after ?? []), state).childNodes);
  draw();
  return {
    element,
    update(next) {
      current = next;
      draw();
    },
  };
}
