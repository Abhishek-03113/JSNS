import {DOMParser} from '@xmldom/xmldom';
import {toByteArray} from 'base64-js';
import {strFromU8, unzipSync} from 'fflate';
import {docxToLines} from '../../paperless/src/web/lib/mcq.ts';

export type PaperFile = {name: string; base64: string};

const body = 'word/document.xml';
const maxBytes = 2 * 1024 * 1024;

export function importPaper({name, base64}: PaperFile): string {
  const bytes = toByteArray(base64);
  if (/\.txt$/i.test(name)) {
    if (bytes.length > maxBytes) throw new Error('The text file exceeds 2 MB.');
    const text = strFromU8(bytes).replace(/^\uFEFF/, '');
    if (/[\u0000\uFFFD]/.test(text)) throw new Error('Save this paper as UTF-8 text and try again.');
    return text;
  }
  if (!/\.docx$/i.test(name)) throw new Error('Choose a .docx or .txt file.');
  let found = false;
  const archive = unzipSync(bytes, {
    filter(entry) {
      if (entry.name !== body) return false;
      if (found) throw new Error('The Word file has more than one document body.');
      if (entry.originalSize > maxBytes) throw new Error('The Word document text exceeds 2 MB.');
      found = true;
      return true;
    },
  });
  const data = archive[body];
  if (!data) throw new Error('This file does not contain a Word document.');
  const xml = strFromU8(data);
  if (/<!DOCTYPE/i.test(xml)) throw new Error('This Word document uses unsupported XML declarations.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return docxToLines(doc as unknown as Document).join('\n');
}
