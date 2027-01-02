import {
  buildPayload,
  defaultSettings,
  isQuestion,
  needsLook,
  parseText,
  type FormSettings,
  type Question,
  type QuizModel,
} from '../../paperless/src/web/lib/mcq.ts';
import {validatePayload} from '../../paperless/src/mcq/script.ts';

export type Draft = {model: QuizModel; settings: FormSettings};

export function readPaper(text: string): Draft {
  const model = parseText(text);
  if (!model.items.some(isQuestion)) {
    throw new Error('Number each question and put choices like A) and B) underneath it.');
  }
  return {model, settings: defaultSettings(model, 'New quiz')};
}

export function choose(draft: Draft, question: Question, answer: number): Draft {
  const items = draft.model.items.map((item) =>
    item === question ? {...question, answer, source: 'you' as const, reviewed: true} : item,
  );
  return {...draft, model: {...draft.model, items}};
}

export function checkAnswer(q: Question) {
  return q.answer < 0 || needsLook(q);
}

export function prepareForm({model, settings}: Draft) {
  const questions = model.items.filter(isQuestion);
  const issue = questions.findIndex(checkAnswer);
  if (issue >= 0) throw new Error(`Confirm the answer to question ${issue + 1} before creating the form.`);
  if (!settings.title.trim()) throw new Error('Enter a quiz title.');
  const result = validatePayload(buildPayload(model, settings));
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return {payload: result.payload, source: 'mobile'};
}
