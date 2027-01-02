/* One question being checked: pick its answer, correct its wording, or confirm a doubtful one. */
import type { MessageKey } from "../../school/i18n.ts";
import { words } from "../lib/language.ts";
import { needsLook, type Flag, type FlagType, type Question } from "../lib/mcq.ts";
import { button } from "../ui/button.ts";
import { box, el, type Content } from "../ui/dom.ts";
import { textInput } from "../ui/field.ts";
import { chip } from "../ui/layout.ts";
import { optionRow, questionCard, questionText } from "./question.ts";

/** Labels a paper may use, to name an added option like the others. */
const LABEL_SETS = [["A", "B", "C", "D", "E", "F"], ["a", "b", "c", "d", "e", "f"], ["अ", "ब", "क", "ड", "इ"]];
const SHOWN_FLAGS: FlagType[] = ["conflict", "noanswer", "dupe", "few", "odd"];

interface ReviewCard {
  question: Question;
  number: number;
  isEditing: boolean;
  onEdit(isEditing: boolean): void;
  /** The question changed. `focus` says which control should have the keyboard afterwards. */
  onChange(focus?: "answer" | "lastOption"): void;
  /** Typed in a box that is still open, so nothing should be redrawn. */
  onType(): void;
}

function note(question: Question, flag: Flag): string | null {
  const t = words();
  const name = (index: number) => (question.options[index] ? `${question.options[index].label}) ${question.options[index].text}` : "");
  if (!SHOWN_FLAGS.includes(flag.t) || (flag.t === "noanswer" && question.answer >= 0)) return null;
  return t(`quiz.note.${flag.t}` as MessageKey, { key: name(question.answer), paper: name(flag.alt ?? -1), options: (flag.texts ?? []).join(", ") });
}

export function reviewCard(input: ReviewCard): HTMLElement {
  const t = words();
  const { question, number, isEditing, onEdit } = input;
  const isFlagged = needsLook(question);
  const marks = question.reviewed ? [] : question.flags.filter(({ t: type }) => SHOWN_FLAGS.includes(type)).map(({ t: type }) => chip(t(`quiz.flag.${type}` as MessageKey), "warn"));
  const edit = !isEditing && button(t("action.edit"), () => onEdit(true), { variant: "quiet", describe: `${t("action.edit")}, ${t("quiz.question", { number })}` });
  return questionCard(number, isFlagged, [...marks, edit], ...(isEditing ? editor(input) : answers(input, isFlagged)));
}

function editor({ question, onEdit, onChange, onType }: ReviewCard): Content[] {
  const t = words();
  const wording = el("textarea", "edit-field");
  wording.value = question.q;
  wording.setAttribute("aria-label", t("quiz.questionText"));
  wording.oninput = () => {
    question.q = wording.value;
    onType();
  };
  const options = question.options.map((option) => {
    const control = textInput(option.text, (value) => {
      option.text = value;
      onType();
    }, { describe: t("quiz.option", { label: option.label }) });
    control.className = "edit-field";
    return box("edit-opt", el("span", "lbl", option.label), control);
  });
  const finish = () => {
    const correct = question.options[question.answer];
    question.options = question.options.filter((option) => option.text.trim() !== "");
    question.answer = correct ? question.options.indexOf(correct) : -1;
    question.flags = question.flags.filter(({ t: type }) => type !== "odd" && type !== "dupe" && !(type === "few" && question.options.length >= 2));
    onEdit(false);
  };
  const add = () => {
    const used = question.options.map(({ label }) => label);
    const set = LABEL_SETS.find((labels) => used.every((label) => labels.includes(label))) ?? LABEL_SETS[0]!;
    question.options.push({ label: set.find((label) => !used.includes(label)) ?? String(question.options.length + 1), text: "" });
    onChange("lastOption");
  };
  return [wording, ...options, box("q-foot", button(t("action.done"), finish), button(t("quiz.addOption"), add, { variant: "quiet" }))];
}

function answers({ question, onChange }: ReviewCard, isFlagged: boolean): Content[] {
  const t = words();
  const marked = question.reviewed ? undefined : question.flags.find(({ t: type }) => type === "conflict")?.alt;
  const options = question.options.map((option, index) => {
    const pick = button("", () => {
      question.answer = index;
      question.reviewed = true;
      question.source = "you";
      question.flags = question.flags.filter(({ t: type }) => type !== "noanswer" && type !== "conflict");
      onChange("answer");
    }, { variant: "plain", isPressed: index === question.answer });
    pick.classList.toggle("is-alt", index === marked);
    return optionRow(pick, option.label, option.text, index === question.answer);
  });
  const notes = question.reviewed ? [] : question.flags.map((flag) => note(question, flag)).filter((text) => text !== null);
  const confirm = () => {
    question.reviewed = true;
    onChange("answer");
  };
  return [
    ...questionText(question.q, question.word),
    box("opts", ...options),
    ...notes.map((text) => el("div", "note", text)),
    isFlagged && question.answer >= 0 && box("q-foot", button(t("quiz.looksRight"), confirm)),
  ];
}
