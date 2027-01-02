/* A walk through the real pages. It points at things and never fills anything in. */
import type { MessageKey, Translate } from "../../school/i18n.ts";
import { $, el } from "../lib/ui.ts";
import { button } from "./page.ts";

interface Stop {
  path: string;
  /** Matches `data-tour` on the page. */
  target: string;
  title: MessageKey;
  text: MessageKey;
}
const STOPS: Stop[] = [
  { path: "/school", target: "fill", title: "tour.fillTitle", text: "tour.fillText" },
  { path: "/school", target: "auto", title: "tour.autoTitle", text: "tour.autoText" },
  { path: "/school/meals", target: "menu", title: "tour.menuTitle", text: "tour.menuText" },
  { path: "/school/stock", target: "stock", title: "tour.stockTitle", text: "tour.stockText" },
  { path: "/school/reports", target: "reports", title: "tour.reportsTitle", text: "tour.reportsText" },
  { path: "/school/settings", target: "settings", title: "tour.schoolTitle", text: "tour.schoolText" },
];

let current: number | null = null;

/** Goes to a stop, or ends the tour with null. */
export async function goToStop(stop: number | null, t: Translate, open: (path: string) => Promise<void>) {
  const isFinished = stop !== null && stop >= STOPS.length;
  current = isFinished ? null : stop;
  if (isFinished) await open("/school");
  else if (stop !== null && location.pathname !== STOPS[stop]!.path) await open(STOPS[stop]!.path);
  drawTour(t, open, true);
}

/** Called after every drawing of the page, as the highlighted part is then a new element. */
export function drawTour(t: Translate, open: (path: string) => Promise<void>, isNewStop = false) {
  document.querySelector(".tour-target")?.classList.remove("tour-target");
  const bar = $("tour-bar");
  bar.hidden = current === null;
  if (current === null) return bar.replaceChildren();
  const at = current;
  const stop = STOPS[at]!;
  if (location.pathname === stop.path) {
    const target = document.querySelector(`[data-tour="${stop.target}"]`);
    target?.classList.add("tour-target");
    if (isNewStop) target?.scrollIntoView({ block: "center" });
  }
  if (!isNewStop && bar.childElementCount && bar.lang === document.documentElement.lang) return;

  bar.lang = document.documentElement.lang;
  const copy = el("div", "tour-copy");
  copy.setAttribute("aria-live", "polite");
  copy.append(el("small", undefined, t("tour.step", { step: at + 1, total: STOPS.length })), el("b", undefined, t(stop.title)), el("span", undefined, t(stop.text)));
  const actions = el("div", "row");
  const back = button(t("action.back"), () => void goToStop(at - 1, t, open), "btn");
  back.disabled = at === 0;
  const next = button(t(at === STOPS.length - 1 ? "tour.finish" : "tour.next"), () => void goToStop(at + 1, t, open), "btn next");
  actions.append(button(t("tour.end"), () => void goToStop(null, t, open), "btn end"), back, next);
  const inner = el("section", "tour-inner");
  inner.setAttribute("aria-label", t("shell.tour"));
  inner.append(copy, actions);
  const hadFocus = bar.contains(document.activeElement);
  bar.replaceChildren(inner);
  if (isNewStop && (hadFocus || at === 0)) next.focus({ preventScroll: true });
}
