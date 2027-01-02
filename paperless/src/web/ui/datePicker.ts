/* The one calendar for choosing a day, a month or an academic year. It drops from its button, and is a sheet from the bottom on phones. */
import { addDays, addMonths, datesOfMonth, lastDateOf, monthOf, today, weekdayOf } from "../../school/calendar.ts";
import { dayLabel, monthLabel, monthName, shortWeekdayLabel, type MessageKey } from "../../school/i18n.ts";
import { storedLanguage, words } from "../lib/language.ts";
import { button, iconButton } from "./button.ts";
import { box, el, nest } from "./dom.ts";
import { icon } from "./icons.ts";

type Unit = "day" | "month" | "year";
interface PickerOptions {
  /** What is chosen: a date, a month "2027-01", or one of `years`. */
  unit?: Unit;
  years?: string[];
  min?: string;
  max?: string;
  describe?: string;
  key?: string;
  /** With a button on each side for the one before and after. */
  hasSteps?: boolean;
}
const COLUMNS: Record<Unit, number> = { day: 7, month: 3, year: 3 };
/** Space kept between the calendar, its button and the edges of the screen. */
const GAP_PX = 8;

export function dateText(value: string, unit: Unit = "day"): string {
  const language = storedLanguage();
  if (unit === "day") return `${dayLabel(language, value)} ${value.slice(0, 4)}`;
  return unit === "month" ? monthLabel(language, value) : value;
}

export function datePicker(value: string, onChange: (value: string) => void, options: PickerOptions = {}): HTMLElement {
  return new DatePicker(value, onChange, options).element;
}

class DatePicker {
  readonly element = el("span", "date-picker");
  private readonly unit: Unit;
  private readonly control: HTMLButtonElement;
  private readonly text = el("span");
  private readonly panel = box("calendar-panel");
  private readonly steps: { control: HTMLButtonElement; by: number }[] = [];
  /** What the open calendar lists. Choosing a day can pass through the months. */
  private view: Unit;
  /** The one the arrow keys are on. */
  private at: string;

  constructor(
    private value: string,
    private readonly onChange: (value: string) => void,
    private readonly options: PickerOptions,
  ) {
    const t = words();
    this.unit = this.view = options.unit ?? "day";
    this.at = value;
    this.control = button("", () => {}, { variant: "plain", key: options.key });
    this.control.className = "input ready date-button";
    this.control.setAttribute("aria-haspopup", "dialog");
    this.control.append(icon("calendar"), this.text);
    this.panel.popover = "auto";
    this.panel.setAttribute("role", "dialog");
    this.panel.setAttribute("aria-label", options.describe ?? t("calendar.choose"));
    // Named as its opener, so pressing it again closes instead of reopening.
    this.control.popoverTargetElement = this.panel;
    this.control.onclick = (event) => {
      event.preventDefault();
      if (this.panel.matches(":popover-open")) this.panel.hidePopover();
      else this.open();
    };
    // It can sit inside a label, which would pass clicks on to the button.
    this.panel.onclick = (event) => (event.target as Element).closest("button") || event.preventDefault();
    this.panel.onkeydown = this.onKey;
    this.panel.addEventListener("toggle", (event) => {
      if (event.newState === "open") addEventListener("scroll", this.onScroll, true);
      else removeEventListener("scroll", this.onScroll, true);
    });

    if (options.hasSteps) {
      this.element.classList.add("stepper");
      this.element.append(this.step("back", -1), this.control, this.step("forward", 1), this.panel);
    } else this.element.append(this.control, this.panel);
    this.drawValue();
  }

  private isOpenTo = (value: string) => (!this.options.min || value >= this.options.min) && (!this.options.max || value <= this.options.max) && (!this.options.years || this.options.years.includes(value));
  /** A month can be looked at when any of its days can be chosen. */
  private isMonthOpen = (month: string) => (this.unit === "month" ? this.isOpenTo(month) : (!this.options.min || lastDateOf(month) >= this.options.min) && (!this.options.max || `${month}-01` <= this.options.max));
  private moved(value: string, by: number, unit: Unit): string {
    if (unit === "day") return addDays(value, by);
    if (unit === "month") return addMonths(value, by);
    const years = this.options.years ?? [];
    return years[years.indexOf(value) + by] ?? "";
  }

  private step(name: "back" | "forward", by: number): HTMLButtonElement {
    const control = iconButton(name, words()(`calendar.${name}.${this.unit}`), () => this.choose(this.moved(this.value, by, this.unit)));
    if (this.options.key) control.dataset.key = `${this.options.key} ${name}`;
    this.steps.push({ control, by });
    return control;
  }
  private drawValue() {
    const text = dateText(this.value, this.unit);
    this.text.textContent = text;
    if (this.options.describe) this.control.setAttribute("aria-label", `${this.options.describe}, ${text}`);
    for (const { control, by } of this.steps) control.disabled = !this.isOpenTo(this.moved(this.value, by, this.unit));
  }
  private choose(value: string) {
    if (this.panel.matches(":popover-open")) this.panel.hidePopover();
    if (value === this.value || !this.isOpenTo(value)) return;
    this.value = value;
    this.drawValue();
    this.onChange(value);
  }

  private open() {
    this.view = this.unit;
    this.at = this.value;
    this.draw();
    this.panel.showPopover();
    this.place();
    this.focus();
  }
  /** Under the button, or above it when there is no room below. Phones place it with CSS. */
  private place() {
    const button = this.control.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = this.panel;
    const below = button.bottom + GAP_PX;
    const top = below + height > innerHeight && button.top > height + GAP_PX ? button.top - height - GAP_PX : Math.min(below, innerHeight - height - GAP_PX);
    this.panel.style.setProperty("--top", `${Math.max(GAP_PX, top)}px`);
    this.panel.style.setProperty("--left", `${Math.max(GAP_PX, Math.min(button.left, innerWidth - width - GAP_PX))}px`);
  }
  /** It would be left hanging away from its button. */
  private readonly onScroll = (event: Event) => {
    if (!this.element.isConnected || !this.panel.contains(event.target as Node)) this.panel.hidePopover();
  };
  private focus = () => this.panel.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
  /** Turns the calendar without moving the keyboard from the button that turned it. */
  private turn(at: string, view: Unit = this.view) {
    const key = (document.activeElement as HTMLElement | null)?.dataset.turn;
    this.at = at;
    this.view = view;
    this.draw();
    const same = key && this.panel.querySelector<HTMLButtonElement>(`[data-turn="${key}"]`);
    if (same && !same.disabled) same.focus();
    else this.focus();
  }

  private draw() {
    const t = words();
    const { view } = this;
    const now = this.unit === "day" ? today() : monthOf(today());
    const jump = this.unit !== "year" && this.isOpenTo(now) && box("calendar-foot", button(t(this.unit === "day" ? "calendar.today" : "calendar.thisMonth"), () => this.choose(now), { variant: "link" }));
    this.panel.replaceChildren(...box("", view !== "year" && this.head(), view === "day" && this.weekdays(), this.grid(), jump).childNodes);
    this.panel.dataset.view = view;
  }
  /** The month or year on show, with the one before and after. */
  private head(): HTMLElement {
    const t = words();
    const { view, at } = this;
    const unit = view === "day" ? "month" : "year";
    const turn = (name: "back" | "forward", by: number) => {
      const month = addMonths(monthOf(at), view === "day" ? by : by * 12);
      const isAny = view === "day" ? this.isMonthOpen(month) : Array.from({ length: 12 }, (_, i) => `${month.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`).some(this.isMonthOpen);
      const control = iconButton(name, t(`calendar.${name}.${unit}` as MessageKey), () => this.turn(view === "day" ? this.nearest(`${month}${at.slice(7)}`) : month));
      control.dataset.turn = name;
      control.disabled = !isAny;
      return control;
    };
    const title = view === "day" ? dateText(monthOf(at), "month") : at.slice(0, 4);
    // From the days, the title opens the months of the year.
    const middle = view === "day" ? button(title, () => this.turn(monthOf(at), "month"), { variant: "plain", describe: `${title}, ${t("calendar.chooseMonth")}` }) : el("b", undefined, title);
    middle.classList.add("calendar-title");
    middle.setAttribute("aria-live", "polite");
    return box("calendar-head", turn("back", -1), middle, turn("forward", 1));
  }
  private weekdays(): HTMLElement {
    const names = box("calendar-weekdays", ...Array.from({ length: 7 }, (_, weekday) => el("span", undefined, shortWeekdayLabel(storedLanguage(), weekday))));
    names.setAttribute("aria-hidden", "true");
    return names;
  }

  private grid(): HTMLElement {
    const { view, at, value } = this;
    const language = storedLanguage();
    const now = view === "day" ? today() : view === "month" ? monthOf(today()) : "";
    const current = view === "month" ? monthOf(value) : value;
    const items =
      view === "day" ? datesOfMonth(monthOf(at)) : view === "month" ? Array.from({ length: 12 }, (_, i) => `${at.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`) : this.options.years!;
    const isOpen = view === "month" ? this.isMonthOpen : this.isOpenTo;
    const reached = view === "month" ? monthOf(at) : at;
    const cells = items.map((item) => {
      const label = view === "day" ? String(Number(item.slice(8))) : view === "month" ? monthName(language, item) : item;
      const isPassing = view === "month" && this.unit === "day";
      const cell = button(label, () => (isPassing ? this.turn(this.nearest(`${item}-01`), "day") : this.choose(item)), { variant: "plain", describe: dateText(item, view), isDisabled: !isOpen(item), isPressed: item === current });
      cell.className = "calendar-cell";
      cell.tabIndex = item === reached ? 0 : -1;
      if (item === now) cell.setAttribute("aria-current", "date");
      if (view === "day" && item.endsWith("-01")) cell.style.gridColumnStart = String(weekdayOf(item) + 1);
      return cell;
    });
    return nest(box("calendar-grid"), ...cells);
  }
  /** The closest day that exists and can be chosen. "2027-02-31" becomes the last of February. */
  private nearest(date: string): string {
    const last = lastDateOf(monthOf(date));
    const real = date > last ? last : date;
    const { min, max } = this.options;
    return min && real < min ? min : max && real > max ? max : real;
  }

  private readonly onKey = (event: KeyboardEvent) => {
    if (!(event.target as Element).classList.contains("calendar-cell")) return;
    const { view, at } = this;
    const row = COLUMNS[view];
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -row, ArrowDown: row }[event.key];
    const page = { PageUp: -1, PageDown: 1 }[event.key];
    let next = "";
    if (by) next = this.moved(view === "month" ? monthOf(at) : at, by, view);
    else if (page && view === "day") next = this.nearest(`${addMonths(monthOf(at), page)}${at.slice(7)}`);
    else if (page && view === "month") next = addMonths(monthOf(at), page * 12);
    else return;
    event.preventDefault();
    if (next && (view === "month" ? this.isMonthOpen(next) : this.isOpenTo(next))) this.turn(next);
  };
}
