// Adding files to Memory: pictures, documents, a browser's bookmarks, and WhatsApp chats.
import { toDay } from '../shared/dates.js';
import { dateText, plural } from '../shared/format.js';
import { asTag } from '../shared/text.js';
import { linksIn } from '../lib/chat.js';
import { closeDialog, openDialog, openForm } from '../lib/dialog.js';
import { field, h, toast } from '../lib/dom.js';
import { readFile } from '../lib/files.js';
import { asUrl } from '../lib/pictures.js';
import { call, refresh, S } from '../lib/store.js';
import { readNew } from './memory.js';

const close = () => h('div', { class: 'actions' }, h('button', { type: 'button', onclick: closeDialog }, 'Close'));
const explain = (title, message) => openDialog(title, h('p', {}, message), close());

/** One file can be looked over first. Several are saved straight away. */
export async function addFiles(files) {
  const status = h('p', { class: 'muted', role: 'status' }, files.length === 1 ? files[0].name : plural(files.length, 'file'));
  openDialog('Reading…', status);
  if (files.length === 1) {
    let found;
    try { found = await readFile(files[0], (page, of) => { status.textContent = `Page ${page} of ${of}`; }); } catch (e) { return explain('Could not add this file', e.message); }
    return found.picture ? checkPicture(found.picture) : found.chat ? chooseMessages(found.chat) : found.bookmarks ? chooseBookmarks(found.bookmarks) : found.groups ? chooseGroups(found.groups) : found.files ? chooseFiles(found) : checkDocument(found.document);
  }
  const failed = await saveFiles(files, [], (text) => { status.textContent = text; });
  await refresh();
  if (!failed.length) { closeDialog(); return toast(`${plural(files.length, 'file')} added`); }
  openDialog(`${files.length - failed.length} of ${files.length} files added`, h('ul', { class: 'stack' }, failed.map((f) => h('li', {}, f))), close());
}

/** Saves files one after another, and returns what went wrong. */
async function saveFiles(files, tags, say, done = () => {}) {
  const failed = [];
  for (const [i, file] of files.entries()) {
    const tell = (more = '') => say(`${i + 1} of ${files.length}: ${file.name}${more}`);
    tell();
    try {
      const { document, picture } = await readFile(file.open ? await file.open() : file);
      if (!document && !picture) throw new Error('Add bookmarks, chats and zips one at a time.');
      await (picture ? savePicture(picture, picture.name, tags.map((t) => '#' + t).join(' ')) : saveDocument(document, tags, (percent) => tell(`, ${percent}% saved`)));
      done(file);
    } catch (e) { failed.push(`${file.name}: ${e.message}`); }
  }
  return failed;
}

/** What is in a zip, such as a folder from Google Drive. */
function chooseFiles({ name, files }) {
  const status = h('p', { class: 'small muted', role: 'status' }), tag = h('input', { value: asTag(name), maxlength: 30 }), boxes = files.map((f) => [f, h('input', { type: 'checkbox', checked: true })]);
  const chosen = () => boxes.filter(([, box]) => box.checked).map(([f]) => f), count = () => { status.textContent = `${plural(chosen().length, 'file')} chosen`; };
  count();
  openForm(`Add from ${name}`, [h('fieldset', { class: 'folders', onchange: count }, h('legend', {}, 'Files to add'), boxes.map(([f, box]) => h('label', { class: 'pick' }, box, h('span', { class: 'grow' }, f.name)))),
    field('Tag for all of them (optional)', tag), status],
  { saveLabel: 'Add', save: async () => {
    const some = chosen(), label = asTag(tag.value);
    if (!some.length) throw new Error('Choose at least one file.');
    // Unticked once saved, so that trying again does not save it twice.
    const failed = await saveFiles(some, label ? [label] : [], (text) => { status.textContent = text; }, (f) => { boxes.find(([x]) => x === f)[1].checked = false; });
    if (failed.length) { status.textContent = `${some.length - failed.length} of ${some.length} files added.`; throw new Error(failed.join('\n')); }
    return `${plural(some.length, 'file')} added`;
  } });
}

// ---------- pictures ----------

async function savePicture({ name, ...picture }, title = name, text = '') {
  await call('POST', 'memories', { title, text, picture });
  readNew();
}

function checkPicture(picture) {
  const title = h('input', { value: picture.name, maxlength: 200, placeholder: 'Leave empty to name it by what it shows' }), note = h('textarea', { rows: 2, maxlength: 2000, placeholder: 'Anything to add, and #tags' });
  openForm(['Save this picture', 'mind'], [h('img', { class: 'shown', src: asUrl(picture.small), alt: '' }), field('Title (optional)', title), field('Notes and #tags (optional)', note),
    h('p', { class: 'small muted' }, 'LIFE OS keeps a smaller copy and reads the words in it, so you can find it by what it says. The original stays on your device.')],
  { saved: 'Picture saved', save: () => savePicture(picture, title.value, note.value) });
}

// ---------- documents ----------

/** A long document is sent in parts, 20 at a time. progress hears how many percent are done. */
async function saveDocument({ title, text, unit, parts }, tags, progress) {
  const labels = tags.map((t) => '#' + t).join(' ');
  if (!parts.length) return call('POST', 'memories', { kind: 'Document', title, text: [labels, text].filter(Boolean).join('\n') });
  const { id } = await call('POST', 'memories', { title, text: labels, unit, opening: parts[0].text.slice(0, 600), count: parts.length });
  for (let from = 0; from < parts.length; from += 20) {
    progress(Math.round(from / parts.length * 100));
    await insist(() => call('POST', 'parts/' + id, { from, parts: parts.slice(from, from + 20) }));
  }
  readNew();
}

/** Tries again when the connection drops or the server is busy. */
export async function insist(send) {
  for (let wait = 1000; ; wait *= 2) {
    try { return await send(); } catch (e) {
      if (e.status >= 400 && e.status < 429) throw e;
      if (wait > 16000) throw new Error('Only a part of this was saved, because LIFE OS could not be reached. Add it again to finish.');
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

function checkDocument(doc) {
  const title = h('input', { value: doc.title, required: true, maxlength: 200 }), tags = h('input', { maxlength: 200, placeholder: 'dbms unit-3' }), status = h('p', { class: 'small muted', role: 'status' });
  openForm('Add this file', [field('Title', title), field('Tags (optional)', tags),
    h('p', { class: 'small muted' }, `${doc.about} Only the words are saved: keep the file itself on your device.`), status],
  { saveLabel: 'Add', saved: 'File added', save: () => saveDocument({ ...doc, title: title.value }, tags.value.split(/[\s,#]+/).map(asTag).filter(Boolean), (done) => { status.textContent = `Saving, ${done}% done`; }) });
}

// ---------- many things at once ----------

/** Saves everything chosen, a part at a time, and returns what to say about it. If there is too little room, the newest go first. */
async function saveAll(items, [one, many], status) {
  const { room } = await call('POST', 'memories/import', { items: [] }), fitting = items.slice(Math.max(0, items.length - room));
  if (!fitting.length) throw new Error('Memory is full. Delete something first.');
  let added = 0;
  for (let i = 0; i < fitting.length; i += 100) {
    status.textContent = `Saving ${i} of ${fitting.length}…`;
    added += (await call('POST', 'memories/import', { items: fitting.slice(i, i + 100) })).added;
  }
  readNew();
  const had = fitting.length - added, left = items.length - fitting.length;
  return [plural(added, one, many), had && `${had} already saved`, left && `${left} older ones did not fit`].filter(Boolean).join('. ');
}

function chooseBookmarks(folders) {
  if (!folders.length) return explain('No links found', 'In Chrome, open the Bookmark manager, then ⋮ and “Export bookmarks”. Choose the file it saves.');
  chooseFrom('Import bookmarks', 'Folder names become tags. Links you’ve already saved are left out. LIFE OS then visits each page once, so you can find it by what it says.', ['Folders to import', 'folder', 'link'], folders.map((f) => ({ name: f.name || 'No folder', items: f.links })));
}

/** From Google Takeout. */
const chooseGroups = (groups) => chooseFrom('Import from Google', 'Labels and the names of playlists become tags. What you’ve already saved is left out, and so are pictures in notes. The file was read on this device, and only what you choose is saved.', ['What to import', 'one', 'thing'], groups);

/** Many things in groups, each with a box to tick. */
function chooseFrom(title, about, [legend, group, thing], groups) {
  const status = h('p', { role: 'status' }), boxes = groups.map((g) => [g, h('input', { type: 'checkbox', checked: true })]);
  // Oldest first, so the newest ends up at the top of the list.
  const chosen = () => boxes.flatMap(([g, box]) => (box.checked ? g.items : [])).sort((a, b) => a.added - b.added);
  const count = () => { status.textContent = `${plural(chosen().length, thing)} chosen`; };
  count();
  openForm(title, [h('p', { class: 'small muted' }, about),
    h('fieldset', { class: 'folders', onchange: count }, h('legend', {}, legend), boxes.map(([g, box]) => h('label', { class: 'pick' }, box, h('span', { class: 'grow' }, g.name), h('span', { class: 'num muted' }, String(g.items.length))))), status],
  { saveLabel: 'Import', save: () => {
    if (!chosen().length) throw new Error(`Choose at least one${group === 'one' ? '' : ' ' + group}.`);
    return saveAll(chosen(), [`${thing} imported`, `${thing}s imported`], status);
  } });
}

function chooseMessages({ people, messages }) {
  if (!messages.length) return explain('Nothing to save', 'This chat has pictures or notices, but no written messages.');
  // In a chat with yourself everything was written to be kept. In one with others, mostly the links are.
  const links = messages.flatMap(linksIn), linksFirst = links.length > 0 && people > 1;
  const option = (label, items, checked) => h('label', { class: 'pick' }, h('input', { type: 'radio', name: 'what', value: label, checked, disabled: !items.length, required: true }), h('span', { class: 'grow' }, label), h('span', { class: 'num muted' }, String(items.length)));
  const what = h('fieldset', { class: 'folders' }, h('legend', {}, 'What to save'), option('Only links', links, linksFirst), option('Every message', messages, !linksFirst));
  const tag = h('input', { value: 'whatsapp', maxlength: 30 }), status = h('p', { class: 'small muted', role: 'status' });
  const day = (m) => dateText(toDay(new Date(m.added)), S.today);
  openForm('Save from this chat', [
    h('p', { class: 'small muted' }, `${plural(messages.length, 'message')} from ${plural(people, 'person', 'people')}, ${day(messages[0])} to ${day(messages.at(-1))}. The chat was read on this device, and only what you choose here is saved.`),
    what, field('Tag (optional)', tag), status],
  { save: () => {
    const all = what.querySelector('[value="Every message"]').checked, label = asTag(tag.value);
    return saveAll((all ? messages : links).map(({ text, added }) => ({ text: label ? `${text}\n#${label}` : text, added })), all ? ['message saved', 'messages saved'] : ['link saved', 'links saved'], status);
  } });
}
