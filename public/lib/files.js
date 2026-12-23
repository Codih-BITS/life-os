// Finds out what a file is and reads the words in it. This happens on the device: the file itself is never uploaded, except for a smaller copy of a picture.
import { readChat } from './chat.js';
import { MOST, passages } from './passages.js';
import { nameOfPicture, readPicture } from './pictures.js';

const PARTS = 400; // kept of one document
export const ENOUGH = PARTS * MOST; // characters

// How each kind of picture file begins. The first byte of a PNG is read as "‰" by browsers.
const PICTURE = /^(?:[\u0089‰]PNG|\u00ff\u00d8\u00ff|GIF8|BM|RIFF....WEBP|....ftyp(?:avif|heic|heix|mif1))/s;

/** What someone picked or shared: { document } as made() returns it, { picture } as readPicture() does, or { chat } or { bookmarks } to choose from. onpage(page, of) hears how far it is. */
export async function readFile(file, onpage = () => {}) {
  const start = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer());
  if (start.includes('%PDF-')) {
    const { readPdf } = await import('./pdf.js').catch(() => { throw new Error('The PDF reader did not load. Check your connection and try again.'); });
    return { document: await readPdf(file, onpage) };
  }
  if (start.startsWith('PK')) return readZip(file);
  if (PICTURE.test(start)) return { picture: { name: nameOfPicture(nameOf(file)), ...await readPicture(file) } };
  if (/^\u00d0\u00cf\u0011\u00e0/.test(start)) throw new Error('This is an old Word, PowerPoint or Excel file. Save it in the newer format, or as a PDF, first.');
  if (start.includes('\u0000') || /^(image|audio|video)\//.test(file.type)) throw new Error('This kind of file has no words to read.');
  const text = await file.text();
  if (/<!doctype netscape-bookmark/i.test(start)) return { bookmarks: (await import('./bookmarks.js')).readBookmarks(text) };
  if (/<html|<!doctype html/i.test(start)) return { document: made(file, [wordsOfPage(text)]) };
  const chat = readChat(text);
  return chat ? { chat } : { document: made(file, [text]) };
}

/** Chats exported with an iPhone or with pictures are zips, and so are Word and PowerPoint documents. */
async function readZip(file) {
  const entries = await unzip(file);
  const number = (e) => Number(/\d+/.exec(e.name)?.[0] ?? 0);
  const word = entries.find((e) => e.name === 'word/document.xml'), slides = entries.filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.name)).sort((a, b) => number(a) - number(b));
  if (word) {
    const pages = pagesOf(await word.text());
    return { document: made(file, pages, pages.length > 1 ? { unit: 'page' } : {}) };
  }
  if (slides.length) return { document: made(file, await Promise.all(slides.map(async (s) => paragraphs(await s.text()).map(wordsIn).filter(Boolean).join('\n'))), { unit: 'slide' }) };
  const sheets = entries.filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name)).sort((a, b) => number(a) - number(b));
  if (sheets.length) {
    const shared = entries.find((e) => e.name === 'xl/sharedStrings.xml'), words = shared ? all(await shared.text(), 'si').map(wordsIn) : [];
    return { document: made(file, await Promise.all(sheets.map(async (s) => all(await s.text(), 'row').map((row) => cellsOf(row, words)).filter(Boolean).join('\n')))) };
  }
  for (const e of entries.filter((e) => /\.txt$/i.test(e.name))) {
    const chat = readChat(await e.text());
    if (chat) return { chat };
  }
  const groups = await (await import('./takeout.js')).readTakeout(entries);
  if (groups) return { groups };
  const files = entries.filter((e) => READABLE.test(e.name) && !/(^|\/)(__MACOSX\/|\.)/.test(e.name)).map((e) => ({ name: e.name.split('/').at(-1), open: async () => new File([await e.blob()], e.name.split('/').at(-1)) }));
  // Google Drive adds the time to the name of a folder: "DBMS slides-20261223T101500Z-001.zip"
  if (files.length) return { files, name: nameOf(file).replace(/-\d{8}T\d{6}Z(-\d+)+$/, '') };
  throw new Error(/\.zip$/i.test(file.name) ? 'There is nothing in this zip that LIFE OS can read.' : 'LIFE OS cannot read this kind of file.');
}
const READABLE = /\.(pdf|docx|pptx|xlsx|txt|md|html?|png|jpe?g|webp|gif|heic|heif|avif)$/i;

/** A web page saved as a file. */
function wordsOfPage(html) {
  const page = new DOMParser().parseFromString(html, 'text/html');
  page.querySelectorAll('script, style, noscript, nav, footer').forEach((el) => el.remove());
  return `${page.title}\n${page.body.textContent.replace(/\s*\n\s*/g, '\n')}`;
}

const all = (xml, name) => [...new DOMParser().parseFromString(xml, 'text/xml').getElementsByTagNameNS('*', name)], paragraphs = (xml) => all(xml, 'p');
const wordsIn = (el) => [...el.getElementsByTagNameNS('*', 't')].map((t) => t.textContent).join('');

/** A row of an Excel sheet, which keeps the words of all sheets in one place, by number. */
function cellsOf(row, words) {
  return [...row.getElementsByTagNameNS('*', 'c')].map((c) => {
    const value = c.getElementsByTagNameNS('*', 'v')[0]?.textContent ?? '';
    return (c.getAttribute('t') === 's' ? words[Number(value)] ?? '' : value || wordsIn(c)).trim();
  }).filter(Boolean).join(' · ');
}

/** Word notes down where each page began the last time it showed the document. Other programs often do not. */
function pagesOf(xml) {
  const pages = [[]];
  for (const p of paragraphs(xml)) {
    const breaks = p.getElementsByTagNameNS('*', 'lastRenderedPageBreak').length, words = wordsIn(p);
    for (let i = 0; i < breaks; i++) pages.push([]);
    if (words) pages.at(-1).push(words);
  }
  return pages.map((lines) => lines.join('\n'));
}

/**
 * A document ready to save. A short one is a single text. A long one is cut into parts, and unit says what these are: a page, a slide, or simply a part.
 * pages: the text of each. of: how many there really are, if not all were read.
 */
export function made(file, pages, { title = nameOf(file), unit = 'part', of = pages.length } = {}) {
  const all = passages(pages.map((p) => p.replace(/[\u0000\r\p{Co}]/gu, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim())), parts = all.slice(0, PARTS), cut = all.length > PARTS || of > pages.length;
  if (!all.length) throw new Error('There are no words in this file.');
  if (all.length === 1 && !cut) return { title, text: all[0].text, parts: [], about: 'All of it can be searched.' };
  if (unit === 'part') parts.forEach((p, i) => { p.page = p.last = i + 1; });
  const covered = all.length > PARTS ? parts.at(-1).last : pages.length;
  return { title, unit, text: '', parts, about: unit === 'part' ? (cut ? 'Only the first part of this very long file can be searched.' : 'All of it can be searched.')
    : cut ? `The first ${covered} of ${of} ${unit}s can be searched.` : `All ${of} ${unit}s can be searched.` };
}

/** "OS_unit-3 notes.pptx" is called "OS unit-3 notes". */
export const nameOf = (file) => file.name.replace(/\.\w{1,5}$/, '').replace(/[_+]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) || 'File';

const part = async (file, from, to) => new DataView(await file.slice(from, to).arrayBuffer());

/** What is in a zip: [{ name, size, blob(), text() }]. Only the parts asked for are read, so it may be large. */
export async function unzip(file) {
  const tail = await part(file, Math.max(0, file.size - 65557), file.size), entries = [];
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This file is damaged or incomplete.');
  const from = tail.getUint32(end + 16, true);
  if (from === 0xffffffff) throw new Error('This zip is too large to read here. Unpack it, and add the files you want.');
  const list = await part(file, from, from + tail.getUint32(end + 12, true));
  for (let at = 0; at + 46 <= list.byteLength && list.getUint32(at, true) === 0x02014b50;) {
    const [method, size, nameSize, start] = [list.getUint16(at + 10, true), list.getUint32(at + 20, true), list.getUint16(at + 28, true), list.getUint32(at + 42, true)];
    const blob = async () => {
      const head = await part(file, start, start + 30), body = start + 30 + head.getUint16(26, true) + head.getUint16(28, true), packed = file.slice(body, body + size);
      return new Response(method === 8 ? packed.stream().pipeThrough(new DecompressionStream('deflate-raw')) : packed).blob();
    };
    entries.push({ name: new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, nameSize)), size: list.getUint32(at + 24, true), blob, text: async () => (await blob()).text() });
    at += 46 + nameSize + list.getUint16(at + 30, true) + list.getUint16(at + 32, true);
  }
  return entries;
}
