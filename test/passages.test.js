import test from 'node:test';
import assert from 'node:assert/strict';
import { MOST, passages, tidy } from '../public/lib/passages.js';
import { searchable } from '../src/documents.js';

const sentence = (n) => `Sentence number ${n} says a little about paging. `, text = (n) => Array.from({ length: n }, (_, i) => sentence(i)).join('').trim();

test('long pages are cut where a sentence ends, and nothing is lost', () => {
  const parts = passages([text(100), 'The end of a much shorter page.']);
  assert.ok(parts.length > 2 && parts.every((p) => p.text.length <= MOST && p.text.endsWith('.')));
  assert.equal(parts.map((p) => p.text).join(' '), `${text(100)} The end of a much shorter page.`);
  assert.deepEqual([parts[0].page, parts[1].page, parts.at(-1).last], [1, 1, 2]);
  assert.deepEqual(passages(['x'.repeat(4000)]).map((p) => p.text.length), [1800, 1800, 400], 'even without a place to cut');
});
test('short slides are joined, and say where they begin and end', () => {
  assert.deepEqual(passages(['', 'Paging', '', 'TLB', text(20)]).map((p) => [p.page, p.last]), [[2, 5]]);
  assert.deepEqual(passages([text(20), 'Thanks', 'Questions?']).map((p) => [p.page, p.last, p.text.length]), [[1, 1, text(20).length], [2, 3, 18]]);
  assert.deepEqual(passages(['', '']), []);
});
test('a table of contents keeps its lines, and is marked as one', () => {
  const contents = Array.from({ length: 9 }, (_, i) => `${i + 1}.${i} Page tables and how large they get ${'. '.repeat(20)}${i * 7 + 3}`);
  const [page] = tidy([['Contents', ...contents].join('\n')]);
  assert.ok(page.startsWith('Contents\n1.0 Page tables and how large they get … 3\n2.1 Page'), page);
  assert.ok(searchable(page).startsWith(' … contents 1 0 page tables'));
  assert.equal(searchable('Page tables, explained in 1998'), ' page tables explained in 1998 ');
});
test('what repeats on every page is left out, and lines become sentences again', () => {
  const page = (n) => `Operating Systems v1.${n}\nCHAPTER 19\nThe hardware first looks whether the transla-\ntion is already in the cache, and only then in memory.\n1. first item\n2. second item\nTiny note\n${n}\nwww.example.org`;
  const [first] = tidy([1, 2, 3, 4].map(page));
  assert.equal(first, 'The hardware first looks whether the translation is already in the cache, and only then in memory.\n1. first item\n2. second item\nTiny note');
  assert.match(tidy([page(1)])[0], /^Operating Systems v1\.1\n/, 'one page alone keeps everything');
});
