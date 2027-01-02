import assert from 'node:assert/strict';
import test from 'node:test';
import {EXAMPLE_PAPER} from '../../paperless/src/web/lib/example.ts';
import {checkAnswer, choose, prepareForm, readPaper} from './paper.ts';

test('conflicting marked answers must be confirmed before making the form', () => {
  let draft = readPaper(EXAMPLE_PAPER);
  assert.deepEqual(
    draft.model.items.filter(checkAnswer).map((q) => q.n),
    [5, 10, 20],
  );
  assert.throws(() => prepareForm(draft), /question 5/);
  for (const q of draft.model.items.filter(checkAnswer)) {
    draft = choose(draft, q, q.answer);
  }
  const {payload} = prepareForm(draft);
  assert.equal(payload.items.length, 20);
  assert.equal(payload.items[4].answer, 1);
});

test('choosing an answer changes the Google Forms payload and preserves Marathi labels', () => {
  const draft = readPaper('गणित\n१. दोन अधिक दोन?\nअ) तीन\nब) चार');
  assert.throws(() => prepareForm(draft), /question 1/);
  const reviewed = choose(draft, draft.model.items[0], 1);
  const {payload} = prepareForm(reviewed);
  assert.deepEqual(payload.items[0], {q: 'दोन अधिक दोन?', options: ['अ) तीन', 'ब) चार'], answer: 1});
  assert.match(payload.nameLabel, /विद्यार्थ्याचे नाव/);
  assert.equal(draft.model.items[0].answer, -1);
});

test('rejects unstructured text, blank titles and invalid points', () => {
  assert.throws(() => readPaper('Hello world'), /Number each question/);
  const draft = readPaper('1. Where?\nA) Here\n*B) There');
  draft.settings.title = ' ';
  assert.throws(() => prepareForm(draft), /title/);
  draft.settings.title = 'Locations';
  draft.settings.points = 101;
  assert.throws(() => prepareForm(draft), /points/);
});
