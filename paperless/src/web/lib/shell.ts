/* The header every signed-in page shares: who is signed in, the language and signing out. */
import { confirmDialog } from "../ui/dialog.ts";
import { $ } from "../ui/dom.ts";
import { api } from "./api.ts";
import { clearDrafts, hasDrafts, openDrafts } from "./drafts.ts";
import { showLanguage, storedLanguage, storeLanguage, words } from "./language.ts";

export interface Me {
  via: "session" | "mobile";
  user: { email: string; name: string; picture: string };
  google: { connected: boolean; missingScopes: string[] };
  executorConfigured: boolean;
  features: { answerSuggestions: boolean; connector: boolean; apiTokens: boolean };
}

/** Marks the open page in the main menu. */
export function markNav(current: string) {
  for (const link of document.querySelectorAll<HTMLElement>("[data-nav]")) {
    if (link.dataset.nav === current) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

/** Puts the fixed wording in the reader's language. `redraw` does the rest of the page, now and after each switch. */
export function startLanguage(redraw: () => void) {
  const control = $<HTMLButtonElement>("language");
  const draw = () => {
    const language = storedLanguage();
    showLanguage(language, words());
    control.textContent = language === "mr" ? "English" : "मराठी";
    control.lang = language === "mr" ? "en" : "mr";
    redraw();
  };
  control.onclick = () => {
    storeLanguage(storedLanguage() === "mr" ? "en" : "mr");
    draw();
  };
  draw();
}

/** Fills the header, wires sign out and opens the drafts of whoever is signed in, whom it returns. */
export async function startShell(): Promise<Me> {
  if (document.body.dataset.navCurrent) markNav(document.body.dataset.navCurrent);
  $("signout").onclick = async () => {
    const t = words();
    // The next person on this device must not find them.
    if (hasDrafts() && !(await confirmDialog({ title: t("shell.signOut"), text: t("shell.unsavedOnSignOut"), confirm: t("shell.signOut") }))) return;
    clearDrafts();
    await fetch("/auth/logout", { method: "POST", credentials: "same-origin" });
    location.href = "/";
  };
  const me = await api<Me>("GET", "/api/me");
  openDrafts(me.user.email);
  // In the Android app, where connected apps can't be managed.
  document.body.classList.toggle("in-app", me.via === "mobile");
  $("account").textContent = me.user.email;
  if (me.user.picture) {
    const avatar = $<HTMLImageElement>("avatar");
    avatar.src = me.user.picture;
    avatar.hidden = false;
  }
  return me;
}
