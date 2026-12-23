import test from 'node:test';
import assert from 'node:assert/strict';
import { cosine, detectKind, firstUrl, gist, pack, rank } from '../src/memory.js';
import { withSources } from '../src/answer.js';
import { calibration } from '../public/shared/calibration.js';
import { asTag, asWords, findTags, forms, hasWords, searchWords, splitAtWords, stripTags, titleOf } from '../public/shared/text.js';

const ranked = (...args) => { const { found, weak } = rank(...args); return { ids: found.map((f) => f.id), weak }; };

test('links and types', () => {
  assert.equal(firstUrl('see (https://a.com/x).'), 'https://a.com/x');
  assert.equal(firstUrl('javascript:alert(1)'), null);
  assert.equal(detectKind('https://youtu.be/abc'), 'Video');
  assert.equal(detectKind('https://notyoutube.com/abc'), 'Website');
  assert.equal(detectKind('https://a.com/paper.pdf?x=1'), 'Document');
  assert.equal(detectKind(null), 'Note');
});
test('packed vectors keep their direction', () => {
  const v = Array.from({ length: 256 }, (_, i) => Math.sin(i * 1.7));
  assert.ok(cosine(v, pack(v)) > 0.999);
  assert.ok(cosine(v.map((x) => -x), pack(v)) < -0.999);
});
test('ranking by meaning, words, and without AI', () => {
  const unit = (i) => Array.from({ length: 256 }, (_, k) => (k === i ? 1 : 0.01));
  const rows = [{ id: 1, embedding: pack(unit(0)), hits: 0 }, { id: 2, embedding: pack(unit(9)), hits: 0 }, { id: 3, embedding: null, hits: 1 }];
  assert.deepEqual(ranked(rows, unit(0), 1), { ids: [3, 1], weak: false }); // 3 has no vector yet but matches the word
  assert.deepEqual(ranked(rows, null, 1), { ids: [3], weak: false });
  assert.deepEqual(ranked([], unit(0), 1), { ids: [], weak: true });
  // Unrelated notes score up to 0.71 with the real model: offer the nearest, but say they are weak.
  const near = Array.from({ length: 256 }, (_, k) => (k === 0 ? 0.7 : k === 1 ? Math.sqrt(0.51) : 0));
  assert.deepEqual(ranked([{ id: 5, embedding: pack(near), hits: 0 }], unit(0).map((x) => (x === 1 ? 1 : 0)), 2), { ids: [5], weak: true });
});
test('rare words count for more than common ones, and words in the title for more still', () => {
  // Word 0 ("make") is in almost everything, word 1 ("pasta") in one place.
  const rows = [...Array.from({ length: 9 }, (_, i) => ({ id: i + 1, embedding: null, hits: 0b01 })), { id: 10, embedding: null, hits: 0b10 }, { id: 11, embedding: null, hits: 0b10 | 0b10 << 8 }];
  assert.deepEqual(ranked(rows, null, 2), { ids: [11, 10], weak: false });
  assert.deepEqual(ranked(rows.slice(0, 9), null, 2), { ids: [1, 2, 3], weak: true }, 'only the common word: not a match, but the nearest there is');
});
test('what has the words comes first, in the same order before and after the AI has answered', () => {
  const unit = (i) => pack(Array.from({ length: 256 }, (_, k) => (k === i ? 1 : 0.01)));
  const rows = [{ id: 1, embedding: unit(0), hits: 0 }, { id: 2, embedding: unit(9), hits: 0b11 }, { id: 3, embedding: unit(9), hits: 0b11 }, { id: 4, embedding: unit(9), hits: 0b11 | 0b11 << 8 }];
  assert.deepEqual(ranked(rows, null, 2).ids, [4, 3, 2], 'words in the title, then the newest');
  assert.deepEqual(ranked(rows, Array.from({ length: 256 }, (_, k) => (k === 0 ? 1 : 0.01)), 2).ids, [4, 3, 2, 1]);
});
test('a long document is found once, with the parts that say it', () => {
  const vector = (i) => Array.from({ length: 256 }, (_, k) => (k === i ? 1 : 0.01)), unit = (i) => pack(vector(i)), part = (n, i, hits = 0) => ({ id: 7, part: n, page: n, embedding: unit(i), hits });
  const rows = [{ id: 1, embedding: unit(0), hits: 0 }, part(0, 9), part(21, 0), part(22, 9), part(23, 0, 1), part(24, 0), part(25, 0)];
  assert.deepEqual(rank(rows, vector(0), 1).found, [{ id: 7, parts: [23, 21, 24] }, { id: 1, parts: [0] }], 'at most three, the best one first');
  assert.deepEqual(rank(rows, null, 1).found, [{ id: 7, parts: [23] }]);
  const at = (n, page, hits = 1) => ({ id: 7, part: n, page, embedding: null, hits });
  assert.deepEqual(rank([at(1, 2, 1 | 1 << 16), at(2, 40), at(3, 40), at(4, 41)], null, 1).found[0].parts, [2, 4, 1], 'each page once, and a table of contents last');
});
test('an answer names its sources, in the order they come up', () => {
  const notes = [1, 2, 3].map((id) => ({ m: { id, title: `note ${id}`, body: 'long', description: 'long' }, place: id === 3 ? { id: 30, page: 7, last: 8, text: 'long' } : undefined }));
  assert.deepEqual(withSources('The code is 4412 [3]. It changed in May [1, 3][2].', notes), { answer: 'The code is 4412 [1]. It changed in May [2] [1] [3].',
    sources: [{ id: 3, title: 'note 3', place: { id: 30, page: 7, last: 8 } }, { id: 1, title: 'note 1', place: undefined }, { id: 2, title: 'note 2', place: undefined }] });
  assert.equal(withSources('Room 12 [2] [9].', notes).answer, 'Room 12 [1].', 'a note that was never there');
  for (const said of ['NOT FOUND', '**NOT FOUND**.', 'Paris is the capital of France.', 'It is 5 [9].', '']) assert.deepEqual(withSources(said, notes), { answer: null }, said);
  assert.equal(withSources('The page says 404 NOT FOUND [1].', notes).answer, 'The page says 404 NOT FOUND [1].');
});
test('tags', () => {
  assert.deepEqual(findTags('Read this #Exam #os-lab, see https://a.com/#top #exam'), ['exam', 'os-lab']);
  assert.deepEqual(findTags('issue #12 and C# code'), []);
  assert.equal(stripTags('Mess bills #idea, split #finance'), 'Mess bills , split'.replace(' ,', ' ,'));
  assert.equal(titleOf('Mess bills #idea\nsecond line'), 'Mess bills');
  assert.equal(titleOf('#idea'), '#idea');
  assert.deepEqual(['Machine Learning', '2nd year / DBMS', 'C++', '日本語', '123', '---', ''].map(asTag), ['machine-learning', 'nd-year-dbms', '', '日本語', '', '', '']);
});
test('what the AI reads', () => {
  assert.equal(gist({ title: 'Dal', description: '', body: 'Dal\ntoor dal, ghee' }), 'title: none | text: Dal\ntoor dal, ghee');
  assert.equal(gist({ title: 'Black-Scholes', description: 'Values options', body: '' }), 'title: none | text: Black-Scholes. Values options');
});
test('searching by words', () => {
  assert.deepEqual(searchWords('that website explaining how options pricing works'), ['options', 'pricing']);
  assert.deepEqual(searchWords('what is it'), ['what', 'is', 'it'], 'better than nothing');
  assert.equal(asWords('C++ & C# notes: #exam (unit-3)\nपढ़ाई'), ' c++ c# notes exam unit 3 पढ़ाई ');
  const finds = (word, text) => forms(word).some((f) => asWords(text).includes(f));
  for (const [word, text] of [['stories', 'A story.'], ['pricing', 'the price'], ['cars', 'My car, sold'], ['boxes', 'one box'], ['classes', 'class'], ['policy', 'Policies'], ['notes', 'note'], ['c++', 'learn C++'], ['cities', 'city'], ['option', 'options'], ['coding', 'some code'], ['cooking', 'a cook']]) assert.ok(finds(word, text), `${word} finds ${text}`);
  for (const [word, text] of [['car', 'card scare'], ['edit', 'credit'], ['news', 'a new thing'], ['notes', 'not this'], ['class', 'outclassed'], ['string', 'a street']]) assert.ok(!finds(word, text), `${word} does not find ${text}`);
  assert.equal(hasWords('Pay the card bill', searchWords('car insurance')), false);
  assert.equal(hasWords('Car insurance is due', searchWords('car insurance papers')), true);
  assert.deepEqual(splitAtWords('Pricing a car card in C++', searchWords('price of car c++')), ['Pricing a ', 'car', ' card in ', 'C++', '']);
  assert.deepEqual(splitAtWords('nothing', []), ['nothing']);
});
test('calibration', () => {
  const make = (n, right, confidence) => Array.from({ length: n }, (_, i) => ({ confidence, correct: i < right ? 1 : 0 }));
  assert.equal(calibration(make(9, 0, 90)).verdict, null);
  assert.equal(calibration(make(10, 4, 90)).verdict, 'over');
  assert.equal(calibration(make(10, 8, 80)).verdict, 'matched');
  assert.equal(calibration(make(12, 7, 75)).verdict, 'maybe-over', 'a 17 point gap over 12 results may be luck');
  assert.equal(calibration(make(60, 35, 75)).verdict, 'over', 'the same gap over 60 is not');
  assert.equal(calibration(make(20, 20, 60)).verdict, 'under');
  assert.equal(calibration([{ confidence: 50, correct: null }]).n, 0);
});
