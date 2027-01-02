/* A short message that leaves by itself. Green says it worked. */
import { button } from "./button.ts";
import { el } from "./dom.ts";
import { icon } from "./icons.ts";

/** Long enough to notice a "Saved", to read why something failed, and to reach for a button. */
const SHOWN_MS = { done: 1200, problem: 3000, withAction: 8000 };
const FADE_MS = 300;

let element: HTMLElement | null = null;
let timer = 0;

export function toast(text: string, tone: "done" | "problem" = "problem", action?: { label: string; run: () => void }) {
  clearTimeout(timer);
  element?.remove();
  const message = (element = el("div", `toast ${tone}`));
  message.setAttribute("role", tone === "done" ? "status" : "alert");
  if (tone === "done") message.append(icon("check"));
  message.append(el("span", undefined, text));
  if (action) {
    message.append(
      button(action.label, () => {
        message.remove();
        action.run();
      }, { variant: "plain" }),
    );
  }
  document.body.append(message);
  // In the top layer, so it also shows over an open dialog.
  message.popover = "manual";
  message.showPopover?.();
  timer = window.setTimeout(() => {
    message.classList.add("fading");
    timer = window.setTimeout(() => message.remove(), FADE_MS);
  }, SHOWN_MS[action ? "withAction" : tone]);
}
