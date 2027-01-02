/* The menus and the order the weeks follow them in, while they are being changed. No screen in here. */
import { DEFAULT_NORMS } from "../../school/meals/defaultNorms.ts";
import { WEEKS_IN_MONTH, type MealNorms, type WeekPlan } from "../../school/meals/norms.ts";
import { DraftStore } from "../lib/drafts.ts";

export const PATTERNS = ["two", "same", "each", "pick"] as const;
/** How the month goes through its menus. "pick" is a choice for every week. */
export type Pattern = (typeof PATTERNS)[number];

interface State {
  menus: WeekPlan[];
  order: number[];
  /** The way that was chosen, which stays chosen even while the weeks also match another. */
  chosen: Pattern | null;
  /** How many menus there were before "each week" added copies, which go again if another way is chosen. */
  ownCount: number | null;
  isOnlyThisMonth: boolean;
}
const drafts = new DraftStore<State>("menu");
const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const READY = DEFAULT_NORMS.weekPlans;

export class MenuPlan {
  private state: State;
  private isSaving = false;
  private readonly dishes: Set<string>;

  constructor(
    private readonly key: string,
    private readonly norms: MealNorms,
  ) {
    this.dishes = new Set(norms.dishes.map((dish) => dish.name));
    const draft = drafts.get(key);
    // A dish may have been renamed or removed since.
    this.state = draft?.menus.flat().every((dish) => this.dishes.has(dish)) ? draft : this.saved();
  }
  private saved = (): State => ({ menus: structuredClone(this.norms.weekPlans), order: [...this.norms.weekOrder], chosen: null, ownCount: null, isOnlyThisMonth: false });

  get menus(): readonly WeekPlan[] {
    return this.state.menus;
  }
  get order(): readonly number[] {
    return this.state.order;
  }
  get isOnlyThisMonth() {
    return this.state.isOnlyThisMonth;
  }
  set isOnlyThisMonth(value: boolean) {
    this.state.isOnlyThisMonth = value;
  }
  get isChanged() {
    return !isSame([this.menus, this.order], [this.norms.weekPlans, this.norms.weekOrder]);
  }
  get isFull() {
    return this.menus.length >= WEEKS_IN_MONTH;
  }
  get pattern(): Pattern {
    const { chosen, order } = this.state;
    if (chosen) return chosen;
    const count = new Set(order).size;
    if (count === 1) return "same";
    if (count === WEEKS_IN_MONTH) return "each";
    return order.every((menu, i) => menu === order[i % 2]) ? "two" : "pick";
  }
  /** The ready-made menus can come back while their dishes are still there. */
  get canGoBack() {
    return !isSame([this.menus.slice(0, READY.length), this.order], [READY, DEFAULT_NORMS.weekOrder]) && READY.flat().every((dish) => this.dishes.has(dish));
  }
  /** Weeks of the month that follow a menu, counted from 1. */
  weeksOf = (menu: number) => this.order.flatMap((followed, i) => (followed === menu ? [i + 1] : []));
  /** The weeks that go together: odd and even for two in turn, otherwise those of each menu in use. */
  slots(): number[][] {
    if (this.pattern === "two") return [0, 1].map((turn) => this.order.flatMap((_, i) => (i % 2 === turn ? [i + 1] : [])));
    return [...new Set(this.order)].sort().map(this.weeksOf);
  }

  setDish(menu: number, weekday: number, dish: string) {
    this.state.menus[menu]![weekday - 1] = dish;
  }
  add() {
    this.growTo(this.menus.length + 1);
  }
  remove(menu: number) {
    this.state.ownCount = null;
    this.state.menus.splice(menu, 1);
    this.state.order = this.order.map((followed) => (followed > menu ? followed - 1 : followed));
  }
  follow(weeks: number[], menu: number, pattern: Pattern) {
    for (const week of weeks) this.state.order[week - 1] = menu;
    this.state.chosen = pattern;
  }
  repeat(pattern: Pattern) {
    const { state } = this;
    state.chosen = pattern;
    const [first = 0, other] = new Set(state.order);
    if (pattern === "same") state.order = state.order.map(() => first);
    if (pattern === "two") {
      this.growTo(2);
      const second = other ?? (first === 0 ? 1 : 0);
      state.order = state.order.map((_, i) => (i % 2 ? second : first));
    }
    if (pattern === "each") {
      state.ownCount ??= state.menus.length;
      this.growTo(WEEKS_IN_MONTH);
      state.order = state.order.map((_, i) => i);
    } else if (state.ownCount !== null && Math.max(...state.order) < state.ownCount) {
      state.menus.length = state.ownCount;
      state.ownCount = null;
    }
  }
  backToReady() {
    this.state.menus = [...structuredClone(READY), ...this.state.menus.slice(READY.length)];
    this.state.order = [...DEFAULT_NORMS.weekOrder];
    this.state.chosen = null;
  }
  /** New menus are the ready-made ones while their dishes are known, otherwise copies of the first two. */
  private growTo(count: number) {
    const { menus } = this.state;
    while (menus.length < count) {
      const ready = READY[menus.length];
      menus.push([...(ready?.every((dish) => this.dishes.has(dish)) ? ready : menus[menus.length % Math.min(2, menus.length)]!)]);
    }
  }

  /** Keeps the changes on this device until they are saved. */
  keep() {
    // While a save is under way, going back to how it was is a change too.
    if (this.isChanged || this.isSaving) drafts.set(this.key, this.state);
    else drafts.delete(this.key);
  }
  reset() {
    this.state = this.saved();
    this.keep();
  }
  /** Runs a save. Changes made meanwhile stay as a draft. */
  async saveWith(send: () => Promise<void>) {
    const sent = structuredClone(this.state);
    this.keep();
    this.isSaving = true;
    try {
      await send();
      drafts.settle(this.key, sent);
    } finally {
      this.isSaving = false;
    }
  }
}
