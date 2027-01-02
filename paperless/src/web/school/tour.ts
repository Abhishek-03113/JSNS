/* Short animated clips of how things are done, played on the app's own pages with a made-up school (demo.ts). Nothing here reads or changes the user's school. */
import { translator, type Language, type MessageKey } from "../../school/i18n.ts";
import { DEFAULT_NORMS } from "../../school/meals/defaultNorms.ts";
import { $, el } from "../lib/ui.ts";
import { startDemo, type DemoSection } from "./demo.ts";
import { button } from "./page.ts";

/** One thing the pointer does. `caption` is the line it belongs to, counted from 0. */
interface Step {
  caption: number;
  /** What the pointer goes to, as a CSS selector. */
  at: string;
  /** Opens a section, as pressing its link does. */
  goTo?: DemoSection;
  /** Typed into a box. */
  type?: string;
  /** Picked from a list. */
  choose?: string;
  /** Only points, or presses too. */
  isPress?: boolean;
  /** Time to look at what came up. */
  lookMs?: number;
}
interface Clip {
  title: MessageKey;
  captions: MessageKey[];
  start: DemoSection;
  /** Leaves the day's attendance to be filled in. */
  isTodayEmpty?: boolean;
  steps: Step[];
}

const nav = (name: string) => `[data-nav="${name}"]`;
const key = (name: string) => `[data-key="${name}"]`;
const SAVE = ".btn-primary";

const CLIPS: Clip[] = [
  {
    title: "tour.attendanceTitle",
    captions: ["tour.attendance1", "tour.attendance2", "tour.attendance3", "tour.attendance4"],
    start: "reports",
    isTodayEmpty: true,
    steps: [
      { caption: 0, at: nav("today"), goTo: "today" },
      { caption: 1, at: key("class-1"), type: "22" },
      { caption: 1, at: key("class-2"), type: "29" },
      { caption: 2, at: `${key("save")} + .btn`, isPress: true },
      { caption: 3, at: key("save"), isPress: true },
    ],
  },
  {
    title: "tour.mealTitle",
    captions: ["tour.meal1", "tour.meal2", "tour.meal3"],
    start: "today",
    steps: [
      { caption: 0, at: ".side .fact" },
      { caption: 1, at: key("dish") },
      { caption: 2, at: key("dish"), choose: DEFAULT_NORMS.dishes[4]!.name },
    ],
  },
  {
    title: "tour.menuTitle",
    captions: ["tour.menu1", "tour.menu2", "tour.menu3", "tour.menu4"],
    start: "meals",
    steps: [
      { caption: 0, at: 'a[href="/school/menus"]', goTo: "menus" },
      { caption: 1, at: key("add menu"), isPress: true },
      { caption: 2, at: key("menu 3 1"), choose: DEFAULT_NORMS.dishes[8]!.name },
      { caption: 3, at: `.save-bar ${SAVE}`, isPress: true },
    ],
  },
  {
    title: "tour.weekTitle",
    captions: ["tour.week1", "tour.week2", "tour.week3"],
    start: "today",
    steps: [
      { caption: 0, at: nav("meals"), goTo: "meals" },
      { caption: 1, at: key("slot 1"), choose: "2" },
      { caption: 2, at: `.save-bar ${SAVE}`, isPress: true },
    ],
  },
  {
    title: "tour.dishTitle",
    captions: ["tour.dish1", "tour.dish2", "tour.dish3", "tour.dish4"],
    start: "meals",
    steps: [
      { caption: 0, at: '.tab[href="/school/dishes"]', goTo: "dishes" },
      { caption: 1, at: key("add"), isPress: true },
      { caption: 1, at: key("dish name"), type: "टोमॅटो भात" },
      { caption: 2, at: key("item turDal"), isPress: true },
      { caption: 3, at: key("save"), isPress: true },
      { caption: 3, at: ".dishes > :last-child" },
    ],
  },
  {
    title: "tour.stockTitle",
    captions: ["tour.stock1", "tour.stock2", "tour.stock3"],
    start: "today",
    steps: [
      { caption: 0, at: nav("meals"), goTo: "meals" },
      { caption: 0, at: '.tab[href="/school/stock"]', goTo: "stock" },
      { caption: 1, at: key("received rice"), type: "150" },
      { caption: 1, at: key("received moongDal"), type: "10" },
      { caption: 2, at: key("save"), isPress: true },
    ],
  },
  {
    title: "tour.reportsTitle",
    captions: ["tour.reports1", "tour.reports2", "tour.reports3"],
    start: "today",
    steps: [
      { caption: 0, at: nav("reports"), goTo: "reports" },
      { caption: 1, at: '.report-row[data-report="form-b"] button', isPress: true, lookMs: 3000 },
      { caption: 2, at: '.report-row[data-report="form-b"] a' },
    ],
  },
  {
    title: "tour.schoolTitle",
    captions: ["tour.school1", "tour.school2", "tour.school3"],
    start: "today",
    steps: [
      { caption: 0, at: nav("school"), goTo: "school" },
      { caption: 1, at: ".setting summary", isPress: true },
      { caption: 2, at: '[data-demo="tour"]' },
    ],
  },
];

const MOVE_MS = 800;
const READ_MS = 1200;
const TYPE_MS = 220;
/** The app's own pages are this wide at most. */
const MAX_SCREEN = 1240;

/** Stops the clip on screen. */
let stop = () => {};

async function play(clip: Clip, input: { stage: HTMLElement; screen: HTMLElement; language: Language; isStill: boolean; isPaused: () => boolean; onCaption: (caption: number) => void }) {
  const { stage, screen, language, isStill, isPaused, onCaption } = input;
  let isStopped = false;
  stop = () => (isStopped = true);
  /** A stopped clip waits for ever, so nothing after it runs. */
  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      let last = performance.now();
      const tick = (now: number) => {
        if (isStopped) return;
        if (!isPaused()) ms -= now - last;
        last = now;
        if (ms <= 0 || isStill) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

  const pointer = el("div", "tour-pointer");
  pointer.hidden = isStill;
  stage.append(pointer);
  /** Scrolls the small screen, and nothing around it, until the target can be seen. */
  const bringIntoView = async (target: Element) => {
    const frame = stage.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    if (box.top >= frame.top + 8 && box.bottom <= frame.bottom - 56) return;
    const scale = frame.width / screen.offsetWidth;
    screen.scrollBy({ top: (box.top + box.height / 2 - frame.top - frame.height / 2) / scale, behavior: isStill ? "instant" : "smooth" });
    await wait(MOVE_MS);
  };
  /** Near the lower right corner, so the words stay readable. */
  const pointAt = (target: Element) => {
    const frame = stage.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    pointer.style.transform = `translate(${box.left - frame.left + Math.min(box.width * 0.8, box.width - 6)}px, ${box.top - frame.top + box.height * 0.85}px)`;
  };

  const goTo = startDemo(screen, language, !clip.isTodayEmpty);
  await goTo(clip.start);
  await wait(READ_MS);
  for (const { caption, at, goTo: section, type, choose, isPress, lookMs = READ_MS } of clip.steps) {
    onCaption(caption);
    const target = screen.querySelector<HTMLInputElement | HTMLSelectElement>(at);
    if (!target) throw new Error(`The tour found no ${at}`);
    await bringIntoView(target);
    pointAt(target);
    await wait(MOVE_MS);
    if (section || type || choose || isPress) {
      pointer.classList.add("down");
      await wait(TYPE_MS);
      pointer.classList.remove("down");
    }
    for (const character of type ?? "") {
      target.value += character;
      target.dispatchEvent(new Event("input"));
      await wait(TYPE_MS);
    }
    if (choose) {
      target.value = choose;
      target.dispatchEvent(new Event("change"));
    }
    if (isPress) target.click();
    if (section) await goTo(section);
    await wait(lookMs);
  }
  if (isStopped) return;
  stop = () => {};
}

export function openTour(language: Language) {
  const dialog = $<HTMLDialogElement>("tour-dialog");
  const t = translator(language);
  const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const showClip = (at: number) => {
    stop();
    const clip = CLIPS[at]!;
    let state: "playing" | "paused" | "ended" = "playing";

    const title = el("h2", "section-title", t(clip.title));
    title.id = "tour-title";
    const name = el("div");
    name.append(el("span", "hint", `${t("tour.step", { step: at + 1, total: CLIPS.length })}. ${t("tour.example")}`), title);
    const head = el("div", "tour-head");
    head.append(name, button(t("tour.close"), () => dialog.close(), "link"));

    const stage = el("div", "tour-stage");
    stage.setAttribute("aria-hidden", "true");
    stage.inert = true;
    const captions = el("ol", "tour-captions");
    const lines = clip.captions.map((caption) => el("li", undefined, t(caption)));
    captions.append(...lines);

    const control = button("", () => {
      if (state === "ended") return start();
      setState(state === "playing" ? "paused" : "playing");
    });
    control.hidden = isStill;
    const setState = (next: typeof state) => {
      state = next;
      control.textContent = t(next === "playing" ? "tour.pause" : next === "paused" ? "tour.play" : "tour.replay");
    };
    const back = button(t("action.back"), () => showClip(at - 1));
    back.disabled = at === 0;
    const isLast = at === CLIPS.length - 1;
    const next = button(t(isLast ? "action.done" : "tour.next"), () => (isLast ? dialog.close() : showClip(at + 1)), "btn btn-primary");
    const foot = el("div", "tour-foot");
    foot.append(control, back, next);

    const start = () => {
      stop();
      const screen = el("div", "tour-screen");
      stage.replaceChildren(screen);
      // As wide as the app is on this device, then made smaller as a whole.
      const width = Math.min(document.documentElement.clientWidth, MAX_SCREEN);
      const scale = stage.clientWidth / width;
      Object.assign(screen.style, { width: `${width}px`, height: `${stage.clientHeight / scale}px`, transform: `scale(${scale})` });
      setState("playing");
      const onCaption = (caption: number) => lines.forEach((line, i) => line.classList.toggle("on", i === caption));
      play(clip, { stage, screen, language, isStill, isPaused: () => state === "paused", onCaption }).then(
        () => screen.isConnected && setState("ended"),
        (error) => {
          console.error(error);
          if (screen.isConnected) setState("ended");
        },
      );
    };

    dialog.replaceChildren(head, stage, captions, foot);
    start();
    next.focus({ preventScroll: true });
  };

  dialog.lang = language;
  dialog.setAttribute("aria-labelledby", "tour-title");
  dialog.onclose = () => {
    stop();
    dialog.replaceChildren();
  };
  if (!dialog.open) dialog.showModal();
  showClip(0);
}
