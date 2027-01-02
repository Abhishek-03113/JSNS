/* A form's links, with copy and open beside them. */
import { words } from "../lib/language.ts";
import { iconButton, iconLink, linkTo } from "./button.ts";
import { box, el } from "./dom.ts";
import { toast } from "./toast.ts";

export async function copy(text: string) {
  const t = words();
  try {
    await navigator.clipboard.writeText(text);
    toast(t("state.copied"), "done");
  } catch {
    toast(t("state.notCopied"));
  }
}

export function linkRow(label: string, url: string | null): HTMLElement {
  const t = words();
  const name = el("span", "link-label", label);
  if (!url || !/^https:\/\//.test(url)) return box("link-row", name, el("span", "muted", t("state.none")));
  const link = linkTo(url.replace(/^https:\/\//, ""), url, { variant: "plain", isNewTab: true });
  link.className = "link-url";
  link.title = url;
  return box("link-row", name, link, iconButton("copy", `${t("action.copy")}, ${label}`, () => void copy(url)), iconLink("open", `${t("today.open")}, ${label}`, url));
}
