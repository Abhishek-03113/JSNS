/* One line of help on a page a school has never used. Only schools set up on this device get them, and each goes for good once read. */
import { button } from "../ui/button.ts";
import { box, el } from "../ui/dom.ts";
import type { SchoolPage } from "./page.ts";

const TIPS = ["today", "menu", "reports"] as const;
export type Tip = (typeof TIPS)[number];
const keyOf = (schoolId: string) => `tips.${schoolId}`;
const left = (schoolId: string) => (localStorage.getItem(keyOf(schoolId)) ?? "").split(" ").filter(Boolean);

export const offerTips = (schoolId: string) => localStorage.setItem(keyOf(schoolId), TIPS.join(" "));
export const endTip = (schoolId: string, tip: Tip) => localStorage.setItem(keyOf(schoolId), left(schoolId).filter((name) => name !== tip).join(" "));

export function tipFor({ school, t }: SchoolPage, tip: Tip): HTMLElement | null {
  if (!left(school.id).includes(tip)) return null;
  const line = box(
    "tip",
    el("p", undefined, t(`tip.${tip}`)),
    button(t("action.gotIt"), () => {
      endTip(school.id, tip);
      line.remove();
    }, { variant: "link" }),
  );
  line.setAttribute("role", "note");
  return line;
}
