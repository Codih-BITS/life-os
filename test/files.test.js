import test from 'node:test';
import assert from 'node:assert/strict';
import { linksIn, readChat } from '../public/lib/chat.js';
import { made, nameOf, readFile, unzip } from '../public/lib/files.js';
import { nameOfPicture } from '../public/lib/pictures.js';
import { zipOf } from '../public/lib/zip.js';
import { fromText } from '../src/memory.js';
import { readAnswer } from '../src/pictures.js';
import { takeout, zip } from './samples.mjs';

const at = (...parts) => new Date(...parts).getTime();
const file = (name, content, type = '') => new File([content], name, { type });

test('what the AI model says about a picture', () => {
  assert.deepEqual(readAnswer('TITLE: Mess menu for the week\nABOUT: A table of meals.\nTEXT: Monday\n\n\n\nIdli'), { title: 'Mess menu for the week', about: 'A table of meals.', words: 'Monday\n\nIdli' });
  assert.deepEqual(readAnswer('**TITLE:** "A cat on a wall."\n\n**ABOUT:** A grey cat,\nasleep.\n\n**TEXT:** None.'), { title: 'A cat on a wall', about: 'A grey cat, asleep.', words: '' });
  assert.equal(readAnswer('I cannot help with that.'), null);
  assert.equal(readAnswer('TITLE: x\nABOUT: y\nTEXT: ' + 'a '.repeat(5000)).words.length, 4000);
});
test('names of pictures that say something, and names that do not', () => {
  for (const name of ['IMG 2041', 'Screenshot 20261223-165032', 'WhatsApp Image 2026-12-23 at 9.41.05 PM', 'PXL 20261223', 'image', '20261223 165032', 'DSC-0041 (2)']) assert.equal(nameOfPicture(name), '', name);
  for (const name of ['Lab timetable', 'dbms unit 3', 'Imagenet results', '3rd sem marksheet']) assert.equal(nameOfPicture(name), name);
});
test('notes from Google Keep and playlists from YouTube', async () => {
  const { groups } = await readFile(file('takeout-20261223T101500Z-001.zip', takeout));
  assert.deepEqual(groups.map((g) => [g.name, g.items.length]), [['Google Keep notes', 3], ['Archived Keep notes', 1], ['YouTube: Exam prep', 2]], 'not what is in the bin, or empty');
  const [[mess, list, page], [old], [video]] = groups.map((g) => g.items), added = 1700000000000;
  assert.deepEqual(mess, { title: 'Mess timings', text: 'Breakfast 7:30 to 9:15\nMenu: https://mess.example/menu\n#hostel-life #food', added }, 'a note with a link in it stays a note');
  assert.deepEqual(list, { title: '✓ Extension cord', text: '✓ Extension cord\n• Bucket', added });
  assert.deepEqual(page, { url: 'https://bio.example/krebs', title: 'Kreb cycle drawn', tag: '', added }, 'one that is only a link is saved as that page');
  assert.equal(old.title, 'Old bus times');
  assert.deepEqual(video, { url: 'https://www.youtube.com/watch?v=aBcDeFgHiJk', title: '', tag: 'exam-prep', added: Date.parse('2024-01-02T10:00:00Z') });
});

test('a zip of files, such as a folder from Google Drive', async () => {
  const found = await readFile(file('DBMS slides-20261223T101500Z-001.zip', zip({ 'DBMS slides/': '', 'DBMS slides/Unit 1.txt': 'Keys', 'DBMS slides/more/Unit 2.PDF': '%PDF-', '__MACOSX/DBMS slides/._Unit 1.txt': 'x', 'DBMS slides/.DS_Store': 'x', 'DBMS slides/code.exe': 'MZ' })));
  assert.deepEqual([found.name, found.files.map((f) => f.name)], ['DBMS slides', ['Unit 1.txt', 'Unit 2.PDF']]);
  const first = await found.files[0].open();
  assert.deepEqual([first.name, await first.text()], ['Unit 1.txt', 'Keys']);
  await assert.rejects(readFile(file('a.zip', zip({ 'a.exe': 'MZ' }))), /nothing in this zip/);
});

test('files put together into a zip come out the same', async () => {
  const bytes = new TextEncoder().encode('₹120 for lunch'), out = await unzip(zipOf([['data.json', bytes], ['pictures/7 नोट.webp', new Uint8Array(0)]]));
  assert.deepEqual(out.map((f) => f.name), ['data.json', 'pictures/7 नोट.webp']);
  assert.equal(await out[0].text(), '₹120 for lunch');
});

test('a chat from Android', () => {
  const chat = readChat(`23/12/25, 9:41\u202fpm - Messages and calls are end-to-end encrypted. Only people in this chat can read them.
23/12/25, 9:42\u202fpm - Asha: https://a.example/joins
23/12/25, 9:43\u202fpm - Asha: first line
second line: with a colon

last line
23/12/25, 9:44\u202fpm - Asha: <Media omitted>
23/12/25, 9:45\u202fpm - Asha: IMG-20251223-WA0001.jpg (file attached)
the caption stays
23/12/25, 9:46\u202fpm - Asha: This message was deleted
23/12/25, 9:46\u202fpm - Asha: null
24/12/25, 12:05\u202fam - Asha: corrected <This message was edited>
`);
  assert.deepEqual(chat, { people: 1, messages: [
    { text: 'https://a.example/joins', added: at(2025, 11, 23, 21, 42) }, { text: 'first line\nsecond line: with a colon\n\nlast line', added: at(2025, 11, 23, 21, 43) },
    { text: 'the caption stays', added: at(2025, 11, 23, 21, 45) }, { text: 'corrected', added: at(2025, 11, 24, 0, 5) }] });
});
test('a chat from an iPhone', () => {
  const chat = readChat('\ufeff[23/12/25, 9:41:05\u202fPM] Asha: \u200eMessages and calls are end-to-end encrypted.\r\n\u200e[23/12/25, 9:41:06\u202fPM] Asha: \u200eimage omitted\r\n[23/12/25, 9:42:00\u202fPM] Ravi K: Notes: https://a.example\r\n\u200e[23/12/25, 9:43:00\u202fPM] Asha: Look at this \u200e<attached: 00000012-PHOTO.jpg>\r\n');
  assert.deepEqual(chat, { people: 2, messages: [{ text: 'Notes: https://a.example', added: at(2025, 11, 23, 21, 42) }, { text: 'Look at this', added: at(2025, 11, 23, 21, 43) }] });
});
test('dates in other languages, and which of day and month comes first', () => {
  const first = (text) => readChat(text).messages[0].added;
  for (const line of ['12/23/25, 9:41 PM - A: x', '23.12.25, 21:41 - A: x', '2025-12-23, 9:41 p.m. - A: x', '23/12/2025, 21:41 - A: x', '[23.12.25, 21:41:09] A: x']) assert.equal(first(line), at(2025, 11, 23, 21, 41), line);
  assert.equal(first('2/11/25, 21:41 - A: x\n3/1/25, 21:41 - A: y'), at(2025, 1, 11, 21, 41), 'a chat only runs forwards');
  assert.equal(first('2/11/25, 21:41 - A: x\n3/11/25, 21:41 - A: y'), at(2025, 10, 2, 21, 41), 'day first when both would do');
});
test('text that is not a chat', () => {
  for (const text of ['Shopping\n23/12/25, 9:41 pm - Asha: milk', '2025-12-23 09:41 - started the server\n2025-12-23 09:42 - stopped', '', 'x']) assert.equal(readChat(text), null, text);
});
test('one entry for each link in a message', () => {
  const texts = (text) => linksIn({ text, added: 1 }).map((x) => x.text);
  assert.deepEqual(texts('no link here'), []);
  assert.deepEqual(texts('good one\nhttps://a.example/1'), ['good one\nhttps://a.example/1'], 'what is written around a single link stays with it');
  assert.deepEqual(texts('Resources\nDBMS: https://a.example/1\nOS https://a.example/2 https://a.example/3'), ['DBMS: https://a.example/1', 'https://a.example/2', 'https://a.example/3']);
});
test('zip files', async () => {
  const entries = await unzip(file('a.zip', zip({ 'one.txt': 'first', 'folder/two.txt': 'é'.repeat(5000) })));
  assert.deepEqual(entries.map((e) => e.name), ['one.txt', 'folder/two.txt']);
  assert.deepEqual([await entries[0].text(), await entries[1].text()], ['first', 'é'.repeat(5000)]);
  await assert.rejects(unzip(file('b.zip', 'PK but not really')), /damaged/);
});
test('telling files apart', async () => {
  const chat = '23/12/25, 9:41 pm - Asha: hello';
  assert.equal((await readFile(file('WhatsApp Chat with Asha.txt', chat))).chat.messages.length, 1);
  assert.equal((await readFile(file('WhatsApp Chat - Asha.zip', zip({ 'IMG-1.jpg': 'x', '_chat.txt': chat })))).chat.messages.length, 1);
  assert.deepEqual((await readFile(file('os_unit-3+notes.md', '# Paging\n\n\n\nTLB   \nhits\r\n'))).document, { title: 'os unit-3 notes', text: '# Paging\n\nTLB\nhits', parts: [], about: 'All of it can be searched.' });
  const long = (await readFile(file('long.txt', 'word '.repeat(9000)))).document, tooLong = (await readFile(file('longer.txt', 'word '.repeat(200000)))).document;
  assert.deepEqual([long.unit, long.text, long.about, long.parts.map((p) => p.page)], ['part', '', 'All of it can be searched.', Array.from({ length: long.parts.length }, (_, i) => i + 1)]);
  assert.deepEqual([tooLong.parts.length, tooLong.about], [400, 'Only the first part of this very long file can be searched.']);
  for (const [name, content, says] of [['old.doc', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0]), /Save it in the newer format/], ['song.mp3', new Uint8Array([73, 68, 51, 4, 0, 0]), /no words to read/], ['empty.txt', ' \n', /no words in this file/], ['drawing.odg', zip({ 'content.xml': '' }), /cannot read this kind/]]) await assert.rejects(readFile(file(name, content)), says, name);
  assert.equal(nameOf({ name: '.pdf' }), 'File');
  globalThis.createImageBitmap = async () => { throw new Error('Only browsers can open pictures'); };
  const starts = { 'a.png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0], 'b.jpg': [0xff, 0xd8, 0xff, 0xe0, 0], 'c.webp': [...Buffer.from('RIFF\0\n\x01\0WEBP')], 'd.heic': [...Buffer.from('\0\0\0 ftypheic')], 'e.gif': [...Buffer.from('GIF89a\0')] };
  for (const [name, bytes] of Object.entries(starts)) await assert.rejects(readFile(file(name, new Uint8Array(bytes))), /picture could not be opened/, name);
});
test('how much of a document can be searched', () => {
  const f = { name: 'a.pdf' }, page = 'word '.repeat(300), about = (pages, more) => made(f, pages, { unit: 'page', ...more }).about;
  assert.equal(about([page, page]), 'All 2 pages can be searched.');
  assert.equal(about([page, page], { of: 9 }), 'The first 2 of 9 pages can be searched.');
  assert.equal(about(Array(500).fill(page)), 'The first 400 of 500 pages can be searched.');
  assert.equal(about(['short']), 'All of it can be searched.');
});
test('what is stored about something written', () => {
  const [bare, beside, comma, note, named] = [['https://a.example/why-the-sky-is-blue'], ['Rayleigh scattering https://a.example/sky #physics'], ['https://a.example/why-the-sky-is-blue,\n#whatsapp'], ['if (x == null) return'], ['See https://a.example', { title: 'Notes', kind: 'Document' }]].map((args) => fromText(...args));
  assert.deepEqual([bare.title, bare.body, bare.kind, bare.due], ['Why the sky is blue (a.example)', '', 'Website', 1]);
  assert.deepEqual([beside.title, beside.url], ['Rayleigh scattering', 'https://a.example/sky']);
  assert.equal(comma.title, 'Why the sky is blue (a.example)', 'a stray comma is no title');
  assert.equal(note.title, 'if (x == null) return');
  assert.deepEqual([named.title, named.url, named.kind], ['Notes', null, 'Document']);
});
