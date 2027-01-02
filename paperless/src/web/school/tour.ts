/* Short animated clips of how things are done. They play on a drawing of the app with example data: nothing here reads or changes the school. */
import { APP_NAME } from "../../brand.ts";
import { translator, weekdayLabel, type Language, type MessageKey, type Translate } from "../../school/i18n.ts";
import { DEFAULT_NORMS } from "../../school/meals/defaultNorms.ts";
import { $, el } from "../lib/ui.ts";
import { button } from "./page.ts";

/** Something the pointer does. `caption` is the line it belongs to, counted from 0. */
interface Move {
  caption: number;
  /** Where the pointer goes. Without it the clip only waits. */
  to?: HTMLElement;
  act?: () => void;
  /** Typed into `to`, one character at a time. */
  type?: string;
}
interface Clip {
  title: MessageKey;
  captions: MessageKey[];
  /** Draws the starting picture and says what happens on it. */
  draw: (stage: HTMLElement, t: Translate, language: Language) => Move[];
}

const MOVE_MS = 750;
const READ_MS = 1100;
const TYPE_MS = 220;

const NAV = ["shell.today", "shell.meals", "shell.reports", "shell.quizzes", "shell.school"] as const;
const MEAL_TABS = ["nav.meals", "nav.stock", "nav.amounts"] as const;
const [FIRST_WEEK, SECOND_WEEK] = DEFAULT_NORMS.weekPlans as [string[], string[]];

// The drawing of the app

const box = (cls: string, ...content: (Node | string)[]) => {
  const element = el("div", cls);
  element.append(...content);
  return element;
};
const word = (text: string, cls?: string) => el("span", cls, text);
const press = (text: string, cls = "") => word(text, `demo-btn ${cls}`);

function tabs<K extends MessageKey>(cls: string, keys: readonly K[], t: Translate) {
  const items = Object.fromEntries(keys.map((key) => [key, word(t(key))])) as Record<K, HTMLElement>;
  const select = (key: K | null) => keys.forEach((other) => items[other].classList.toggle("on", other === key));
  return { bar: box(cls, ...keys.map((key) => items[key])), items, select };
}

/** The app's top menu over an empty page. `open` shows a page under one of its entries. */
function frame(stage: HTMLElement, t: Translate) {
  const nav = tabs("demo-nav", NAV, t);
  const tour = word(t("shell.tour"), "demo-tour");
  const page = box("demo-page");
  stage.append(box("demo-top", box("demo-brand", el("b", undefined, APP_NAME), tour), nav.bar), page);
  const open = (key: (typeof NAV)[number], ...content: HTMLElement[]) => {
    nav.select(key);
    page.replaceChildren(...content);
  };
  return { nav: nav.items, tour, open };
}

const fact = (label: string, value: HTMLElement | string) => box("demo-row", word(label), typeof value === "string" ? word(value, "demo-value") : value);
const markSaved = (save: HTMLElement, t: Translate) => () => {
  save.classList.add("done");
  save.textContent = t("state.saved");
};

const CLIPS: Clip[] = [
  {
    title: "tour.attendanceTitle",
    captions: ["tour.attendance1", "tour.attendance2", "tour.attendance3", "tour.attendance4"],
    draw(stage, t) {
      const { nav, open } = frame(stage, t);
      const enrolled = [24, 31, 28, 26];
      const inputs = enrolled.map(() => word("", "demo-input"));
      const rows = enrolled.map((count, i) => box("demo-row", word(`${t("class.class")} ${i + 1}`), word(`${t("class.enrolled")} ${count}`, "demo-note"), inputs[i]!));
      const rest = press(t("today.restPresent"));
      const save = press(t("action.save"), "primary");
      const fillRest = () => inputs.forEach((input, i) => (input.textContent ||= String(enrolled[i])));
      return [
        { caption: 0, to: nav["shell.today"], act: () => open("shell.today", ...rows, box("demo-actions", save, rest)) },
        { caption: 1, to: inputs[0]!, type: "22" },
        { caption: 1, to: inputs[1]!, type: "29" },
        { caption: 2, to: rest, act: fillRest },
        { caption: 3, to: save, act: markSaved(save, t) },
      ];
    },
  },
  {
    title: "tour.mealTitle",
    captions: ["tour.meal1", "tour.meal2", "tour.meal3"],
    draw(stage, t) {
      const { open } = frame(stage, t);
      const dish = word(FIRST_WEEK[0]!, "demo-select");
      const tag = word(t("today.fromMenu", { week: 1 }), "chip");
      const options = [FIRST_WEEK[2]!, FIRST_WEEK[4]!, FIRST_WEEK[5]!].map((name) => word(name));
      const list = box("demo-list", ...options);
      list.hidden = true;
      open(
        "shell.today",
        box("demo-row", word(t("meals.cooked")), tag),
        box("demo-picker", dish, list),
        fact(t("today.plates"), "105"),
        fact(t("today.itemUsed", { item: t("food.rice") }), `10.5 ${t("meals.kgShort")}`),
        fact(t("meals.cost"), "271.95"),
      );
      const choose = () => {
        list.hidden = true;
        dish.textContent = options[1]!.textContent;
        tag.textContent = t("today.changedDay");
        tag.classList.add("done");
      };
      return [{ caption: 0 }, { caption: 1, to: dish, act: () => (list.hidden = false) }, { caption: 2, to: options[1]!, act: choose }];
    },
  },
  {
    title: "tour.weekTitle",
    captions: ["tour.week1", "tour.week2", "tour.week3"],
    draw(stage, t, language) {
      const { nav, open } = frame(stage, t);
      const sections = tabs("demo-tabs", MEAL_TABS, t);
      const letters = language === "mr" ? ["अ", "ब"] : ["A", "B"];
      const pick = word(t("menu.menu", { letter: letters[0]! }), "demo-select");
      const days = [1, 2, 3].map((weekday) => word(FIRST_WEEK[weekday - 1]!, "demo-dish"));
      const save = press(t("menu.save"), "primary");
      const choose = () => {
        pick.textContent = t("menu.menu", { letter: letters[1]! });
        days.forEach((day, i) => {
          day.textContent = SECOND_WEEK[i]!;
          day.classList.add("changed");
        });
      };
      const showMenu = () => {
        sections.select("nav.meals");
        open("shell.meals", sections.bar, box("demo-row", word(t("menu.week", { week: 3 })), pick), ...days.map((day, i) => box("demo-row", word(weekdayLabel(language, i + 1)), day)), box("demo-actions", save));
      };
      return [
        { caption: 0, to: nav["shell.meals"], act: showMenu },
        { caption: 0, to: sections.items["nav.meals"] },
        { caption: 1, to: pick, act: choose },
        { caption: 2, to: save, act: markSaved(save, t) },
      ];
    },
  },
  {
    title: "tour.stockTitle",
    captions: ["tour.stock1", "tour.stock2", "tour.stock3"],
    draw(stage, t) {
      const { nav, open } = frame(stage, t);
      const sections = tabs("demo-tabs", MEAL_TABS, t);
      const inputs = [word("", "demo-input"), word("", "demo-input")];
      const balances = ["120", "18"].map((kg) => word(`${t("meals.closing")} ${kg}`, "demo-note"));
      const save = press(t("action.save"), "primary");
      const rows = (["food.rice", "food.moongDal"] as const).map((item, i) => box("demo-row", word(t(item)), balances[i]!, inputs[i]!));
      const showStock = () => {
        sections.select("nav.stock");
        open("shell.meals", sections.bar, box("demo-row", word(t("stock.what")), word(t("meals.received"), "demo-select")), ...rows, box("demo-actions", save));
      };
      const showMeals = () => {
        sections.select("nav.meals");
        open("shell.meals", sections.bar);
      };
      const store = () => {
        markSaved(save, t)();
        ["170", "28"].forEach((kg, i) => {
          balances[i]!.textContent = `${t("meals.closing")} ${kg}`;
          balances[i]!.classList.add("changed");
        });
      };
      return [
        { caption: 0, to: nav["shell.meals"], act: showMeals },
        { caption: 0, to: sections.items["nav.stock"], act: showStock },
        { caption: 1, to: inputs[0]!, type: "50" },
        { caption: 1, to: inputs[1]!, type: "10" },
        { caption: 2, to: save, act: store },
      ];
    },
  },
  {
    title: "tour.reportsTitle",
    captions: ["tour.reports1", "tour.reports2", "tour.reports3"],
    draw(stage, t) {
      const { nav, open } = frame(stage, t);
      const links = [0, 1, 2].map(() => press(t("action.pdf")));
      const rows = (["report.formB", "report.riceBook", "report.monthlyAttendance"] as const).map((report, i) => box("demo-row", word(t(report)), links[i]!));
      const lines = ([["today.plates", "2,310"], ["food.rice", "231"], ["food.oil", "11.6"], ["meals.cost", "5,982.90"]] as const).map(([label, value]) => fact(t(label), value));
      const sheet = box("demo-sheet", el("b", undefined, t("report.formB")), ...lines);
      return [
        { caption: 0, to: nav["shell.reports"], act: () => open("shell.reports", ...rows) },
        { caption: 1, to: links[0]!, act: () => stage.append(sheet) },
        { caption: 2 },
      ];
    },
  },
  {
    title: "tour.schoolTitle",
    captions: ["tour.school1", "tour.school2", "tour.school3"],
    draw(stage, t) {
      const { nav, tour, open } = frame(stage, t);
      const rows = (["nav.classes", "nav.profile", "nav.staff", "nav.access"] as const).map((name) => box("demo-row", word(t(name)), word("+", "demo-note")));
      const detail = box("demo-detail", press(t("settings.addClass")));
      return [
        { caption: 0, to: nav["shell.school"], act: () => open("shell.school", ...rows) },
        { caption: 1, to: rows[0]!, act: () => rows[0]!.after(detail) },
        { caption: 2, to: tour },
      ];
    },
  },
];

// Playing them

/** Stops the clip on screen. */
let stop = () => {};

/** Plays one clip. `isPaused` is asked all the time, so a clip can wait halfway. */
function play(stage: HTMLElement, moves: Move[], onCaption: (caption: number) => void, isPaused: () => boolean, onEnd: () => void) {
  let isStopped = false;
  stop = () => (isStopped = true);
  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      let last = performance.now();
      const tick = (now: number) => {
        if (isStopped) return;
        if (!isPaused()) ms -= now - last;
        last = now;
        if (ms <= 0) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

  const pointer = el("div", "demo-pointer");
  stage.append(pointer);
  /** Near the lower right corner, so the words stay readable. */
  const pointAt = (target: HTMLElement) => {
    const from = stage.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    pointer.style.transform = `translate(${to.left - from.left + to.width * 0.8}px, ${to.top - from.top + to.height * 0.9}px)`;
  };

  void (async () => {
    await wait(READ_MS / 2);
    for (const { caption, to, act, type } of moves) {
      onCaption(caption);
      if (to) {
        pointAt(to);
        await wait(MOVE_MS);
        pointer.classList.add("down");
        to.classList.add("pressed");
        await wait(TYPE_MS);
        pointer.classList.remove("down");
        to.classList.remove("pressed");
      }
      for (const character of type ?? "") {
        to!.textContent += character;
        await wait(TYPE_MS);
      }
      act?.();
      await wait(READ_MS);
    }
    onEnd();
  })();
}

/** The clip's last picture, for people who asked their device for less motion. */
function showResult(moves: Move[]) {
  for (const { to, act, type } of moves) {
    if (type) to!.textContent = type;
    act?.();
  }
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
    const head = box("tour-head", box("tour-name", el("span", "hint", t("tour.step", { step: at + 1, total: CLIPS.length })), title), button(t("tour.close"), () => dialog.close(), "link"));

    const stage = box("demo");
    stage.setAttribute("aria-hidden", "true");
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
    const foot = box("tour-foot", control, back, next);

    const start = () => {
      stop();
      stage.replaceChildren();
      const moves = clip.draw(stage, t, language);
      if (isStill) return showResult(moves);
      setState("playing");
      play(
        stage,
        moves,
        (caption) => lines.forEach((line, i) => line.classList.toggle("on", i === caption)),
        () => state === "paused",
        () => {
          lines.forEach((line) => line.classList.remove("on"));
          setState("ended");
        },
      );
    };

    dialog.replaceChildren(head, stage, captions, el("p", "hint", t("tour.example")), foot);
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
