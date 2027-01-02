import assert from 'node:assert/strict';
import test from 'node:test';
import {strToU8, zipSync} from 'fflate';
import {importPaper} from './importPaper.ts';
import {prepareForm, readPaper} from './paper.ts';

function docx(xml) {
  const archive = zipSync({'word/document.xml': strToU8(xml)});
  return {name: 'quiz.docx', base64: Buffer.from(archive).toString('base64')};
}

test('reads UTF-8 text with Marathi letters and a byte order mark', () => {
  const paper = 'गणित\n१. दोन अधिक दोन?\nअ) तीन\nब) चार';
  const base64 = Buffer.from('\uFEFF' + paper).toString('base64');
  assert.equal(importPaper({name: 'Quiz.TXT', base64}), paper);
});

test('reads compressed Word paragraphs, line breaks, underlines and marked answers', () => {
  const text = importPaper(
    docx(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:body>
      <w:p><w:r><w:t>English</w:t></w:r></w:p>
      <w:p><w:r><w:t>Q1. Identify the word </w:t></w:r>
      <w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>quickly</w:t></w:r></w:p>
      <w:p><w:r><w:t>A) Verb</w:t><w:br/><w:t>*B) Adverb</w:t></w:r></w:p>
    </w:body>
  </w:document>`),
  );
  const {payload} = prepareForm(readPaper(text));
  assert.equal(payload.title, 'English');
  assert.equal(payload.items[0].word, 'quickly');
  assert.equal(payload.items[0].answer, 1);
});

test('rejects unsupported, invalid and oversized files', () => {
  assert.throws(() => importPaper({name: 'quiz.doc', base64: ''}), /Choose/);
  assert.throws(() => importPaper({name: 'quiz.docx', base64: ''}));
  assert.throws(() => importPaper(docx('<!DOCTYPE test><test/>')), /unsupported/);
  assert.throws(() => importPaper(docx('a'.repeat(2 * 1024 * 1024 + 1))), /exceeds/);
});
