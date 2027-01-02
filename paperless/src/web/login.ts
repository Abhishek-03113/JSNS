/* Landing page: the language, why a sign-in failed, and where to go afterwards. */
import { APP_NAME } from "../brand.ts";
import { hasMessage, LANGUAGES, translator, type Language } from "../school/i18n.ts";
import { showLanguage, storedLanguage, storeLanguage } from "./lib/language.ts";
import { $ } from "./lib/ui.ts";

const params = new URLSearchParams(location.search);
const failure = params.get("error");

function draw(language: Language) {
  const t = translator(language);
  showLanguage(language, t);
  document.title = APP_NAME;
  const status = $("status");
  status.hidden = !failure;
  const key = `signIn.${failure}`;
  status.textContent = failure ? t(hasMessage(key) ? key : "signIn.failed") : "";
}

for (const language of LANGUAGES) {
  document.querySelector<HTMLButtonElement>(`[data-language="${language}"]`)!.onclick = () => {
    storeLanguage(language);
    draw(language);
  };
}
draw(storedLanguage());

const asked = params.get("return_to");
const returnTo = asked?.startsWith("/") && !asked.startsWith("//") ? asked : "/school";
$<HTMLAnchorElement>("go").href = "/auth/google?return_to=" + encodeURIComponent(returnTo);
