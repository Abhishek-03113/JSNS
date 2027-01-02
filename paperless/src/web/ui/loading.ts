/* What stands in while something loads, and when it couldn't be. */
import { isAborted } from "../lib/api.ts";
import { errorText } from "../lib/errors.ts";
import { words } from "../lib/language.ts";
import { button } from "./button.ts";
import { box, el } from "./dom.ts";
import { panel } from "./layout.ts";

const bar = (cls: string) => {
  const block = box(`skeleton ${cls}`);
  block.setAttribute("aria-hidden", "true");
  return block;
};
export const skeletonWord = () => bar("word");
export const skeletonLines = (count: number) => Array.from({ length: count }, () => bar("line"));
/** A heading over one large block, as most pages are laid out. */
export const skeletonPage = () => [bar(""), bar("tall")];

export function failure(error: unknown, onRetry: () => void): HTMLElement {
  return panel(undefined, el("p", "status error", errorText(error)), button(words()("action.retry"), onRetry));
}
/** Fills a place once its content has loaded. Failing offers another try in the same place. */
export async function loadInto(host: HTMLElement, placeholder: HTMLElement[], load: () => Promise<Node[]>) {
  host.replaceChildren(...placeholder);
  try {
    host.replaceChildren(...(await load()));
  } catch (error) {
    if (!isAborted(error)) host.replaceChildren(failure(error, () => void loadInto(host, placeholder, load)));
  }
}
