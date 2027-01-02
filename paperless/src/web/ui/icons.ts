/* Line icons (lucide shapes, 1.5 stroke) and the answer-key tick. */
import { el } from "./dom.ts";

const SHAPES = {
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
  open: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>',
  forward: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18M12 3v18"/></svg>',
  minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18"/></svg>',
  tick: '<svg class="tick" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="9"/><path d="M5 9.3l2.6 2.5L13 6.5"/></svg>',
  check: '<svg class="check-mark" viewBox="0 0 18 18" aria-hidden="true"><path d="M3.5 9.5l3.6 3.5L14.5 5"/></svg>',
};
export type Icon = keyof typeof SHAPES;

export function icon(name: Icon): Element {
  const holder = el("span");
  holder.innerHTML = SHAPES[name];
  return holder.firstElementChild!;
}
/** The blue tick. Hidden until `isOn`, so rows keep their width. */
export function tick(isOn: boolean): Element {
  const mark = icon("tick");
  mark.classList.toggle("on", isOn);
  return mark;
}
