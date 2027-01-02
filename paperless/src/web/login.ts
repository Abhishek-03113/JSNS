/* Landing page: the language, the blackboard to try, why a sign-in failed, and where to go afterwards. */
import { hasMessage, LANGUAGES, translator, type Language, type Translate } from "../school/i18n.ts";
import { showLanguage, storedLanguage, storeLanguage } from "./lib/language.ts";
import { iconButton } from "./ui/button.ts";
import { $, box, el, setFigure } from "./ui/dom.ts";

const params = new URLSearchParams(location.search);
const failure = params.get("error");

/** A day to try: children on the roll and present in classes 1 to 5. A phone shows the first three. */
const ROLL = [28, 24, 22, 26, 22];
const present = [24, 23, 21, 24, 21];
const phone = matchMedia("(max-width: 959px)");
/** What one plate of moong dal khichdi takes, and the rice in stock that morning. */
const PLATE = { riceKg: 0.1, dalKg: 0.02, rupees: 2.59 };
const RICE_IN_STOCK_KG = 120;
const sum = (counts: number[]) => counts.reduce((total, count) => total + count, 0);

let t: Translate;

function drawFigures() {
  const shown = phone.matches ? 3 : ROLL.length;
  const roll = sum(ROLL.slice(0, shown));
  const meals = sum(present.slice(0, shown));
  const kg = (amount: number) => `${amount.toFixed(3)} ${t("meals.kgShort")}`;
  const figures: Record<string, string> = {
    roll: String(roll),
    present: String(meals),
    absent: String(roll - meals),
    served: String(meals),
    rice: kg(meals * PLATE.riceKg),
    dal: kg(meals * PLATE.dalKg),
    cost: `₹ ${(meals * PLATE.rupees).toFixed(2)}`,
    "rice-left": kg(RICE_IN_STOCK_KG - meals * PLATE.riceKg),
  };
  for (const [id, text] of Object.entries(figures)) setFigure($(id), text);
}

function classRow(index: number): HTMLElement {
  const enrolled = ROLL[index]!;
  const count = el("output");
  const absent = el("span");
  const change = (by: 1 | -1) => () => {
    present[index]! += by;
    draw();
    drawFigures();
  };
  const fewer = iconButton("minus", t("landing.fewer", { class: index + 1 }), change(-1));
  const more = iconButton("plus", t("landing.more", { class: index + 1 }), change(1));
  function draw() {
    count.textContent = String(present[index]);
    absent.textContent = String(enrolled - present[index]!);
    fewer.disabled = present[index] === 0;
    more.disabled = present[index] === enrolled;
  }
  draw();
  return box("board-row", el("span", undefined, String(index + 1)), el("span", undefined, String(enrolled)), box("board-count", fewer, count, more), absent);
}

function drawBoard() {
  $("classes").replaceChildren(...ROLL.slice(0, phone.matches ? 3 : undefined).map((_, index) => classRow(index)));
  drawFigures();
}

function draw(language: Language) {
  t = translator(language);
  showLanguage(language, t);
  drawBoard();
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
phone.addEventListener("change", drawBoard);

const asked = params.get("return_to");
const returnTo = asked?.startsWith("/") && !asked.startsWith("//") ? asked : "/school";
for (const link of document.querySelectorAll<HTMLAnchorElement>("[data-sign-in]")) link.href = "/auth/google?return_to=" + encodeURIComponent(returnTo);
