// "Put a copy back" on the Connect page. Loaded only when it is used.
import { h, toast } from '../lib/dom.js';
import { unzip } from '../lib/files.js';
import { keptPicture } from '../lib/pictures.js';
import { call, refresh } from '../lib/store.js';
import { plural } from '../shared/format.js';
import { insist } from './files.js';
import { readNew } from './memory.js';

/** What a copy holds that can be put back, and what one of each is called. */
const KINDS = [['todos', 'to-do'], ['deadlines', 'deadline'], ['transactions', 'payment'], ['decisions', 'decision'], ['memories', 'saved thing']];
const DAMAGED = 'This file is damaged, or is not a copy from LIFE OS. Nothing was changed.';

/** Reads a copy made by "Download my data": life-os-data.json, or the zip with it and the pictures inside. */
async function readCopy(file) {
  let text, inside = [];
  if (/\.zip$/i.test(file.name)) {
    inside = await unzip(file);
    text = await inside.find((e) => e.name === 'life-os-data.json')?.text();
  } else text = await file.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(DAMAGED); }
  if (!data?.exported_at || KINDS.some(([table]) => !Array.isArray(data[table]))) throw new Error(DAMAGED);
  return { data, pictures: new Map(inside.map((e) => [e.name, e])) };
}

/** Finds out what is new, without changing anything. Returns { table: [rows] }. */
async function findNew(data, pictures) {
  const fresh = {};
  for (const [table] of KINDS) {
    const rows = data[table], size = table === 'memories' ? 25 : 100; // small batches, because each request may only compute for 10 ms
    let n = 0, left;
    fresh[table] = [];
    for (let i = 0; i < rows.length; i += size) {
      const some = rows.slice(i, i + size);
      left = await insist(() => call('POST', 'restore', { table, rows: some.map(withoutParts), check: true }));
      n += left.new;
      if (left.new) fresh[table].push(...(left.missing ? left.missing.map((k) => some[k]) : some));
    }
    fresh[table].count = n;
    const parts = fresh[table].reduce((sum, m) => sum + (m.unit ? m.parts?.length ?? 0 : 0), 0), shown = fresh[table].filter((m) => m.picture);
    if (left && (n > left.room || parts > left.parts || shown.length > left.pictures)) throw new Error('There is not enough room for this copy. Nothing was changed.');
  }
  // Parts and pictures are sent one after another, so look at all of them before the first one is.
  for (const m of fresh.memories) {
    if (m.unit && !(m.parts?.length && m.parts.every((p) => typeof p?.text === 'string' && p.text.trim() && Number.isSafeInteger(p.page) && p.page > 0 && Number.isSafeInteger(p.last) && p.last >= p.page))) throw new Error(DAMAGED);
    if (m.picture && !pictures.has(m.file)) throw new Error('The pictures of this copy are missing. Choose life-os-data.zip. Nothing was changed.');
    if (m.picture) await createImageBitmap(await pictures.get(m.file).blob()).then((p) => p.close(), () => { throw new Error(DAMAGED); });
  }
  return fresh;
}
const withoutParts = ({ parts, ...row }) => (parts ? { ...row, count: parts.length } : row);

/** Adds saved things in the order they had. A document or picture goes alone, because of its size. */
async function addMemories(memories, pictures, progress) {
  const add = (rows) => insist(() => call('POST', 'restore', { table: 'memories', rows }));
  const alone = (m) => m.unit || m.picture;
  let added = 0;
  for (let i = 0; i < memories.length;) {
    progress(Math.round(i / memories.length * 100));
    const m = memories[i];
    let some = [m];
    if (!alone(m)) { const end = memories.findIndex((x, k) => k > i && (alone(x) || k === i + 25)); some = memories.slice(i, end < 0 ? undefined : end); }
    const file = m.picture && await keptPicture(await pictures.get(m.file).blob());
    const { ids } = await add(some.map((x) => ({ ...withoutParts(x), file })));
    // Parts that already arrived are skipped by the server, so an attempt that was cut short can be finished.
    if (m.unit) for (let from = 0; from < m.parts.length; from += 20) await insist(() => call('POST', 'parts/' + ids[0], { from, parts: m.parts.slice(from, from + 20) }));
    added += some.length; i += some.length;
  }
  return added;
}

/** Puts back a downloaded copy. It shows what is new and asks first, and only ever adds. */
export function putBack(button) {
  const input = h('input', { type: 'file', accept: '.json,.zip' });
  input.onchange = async () => {
    if (!input.files[0]) return;
    button.disabled = true; button.textContent = 'Reading the copy…';
    try {
      const { data, pictures } = await readCopy(input.files[0]), fresh = await findNew(data, pictures);
      const total = KINDS.reduce((n, [table]) => n + fresh[table].count, 0);
      const list = KINDS.filter(([table]) => data[table].length).map(([table, word]) => `${plural(data[table].length, word)}, ${fresh[table].count} new`).join('\n');
      if (!total) toast('Everything in this copy is already here.');
      else if (confirm(`This copy has:\n${list}\n\nAdd the ${plural(total, 'new thing')}? Nothing that is already here changes.`)) {
        button.textContent = 'Adding…';
        let added = 0;
        for (const [table] of KINDS.slice(0, -1)) {
          for (let i = 0; i < fresh[table].length; i += 100) added += (await insist(() => call('POST', 'restore', { table, rows: fresh[table].slice(i, i + 100) }))).added;
        }
        added += await addMemories(fresh.memories, pictures, (done) => { button.textContent = `Adding, ${done}% done…`; });
        await refresh();
        if (fresh.memories.length) readNew();
        toast(`Added ${plural(added, 'thing')}`);
      }
    } catch (e) { toast(e.message); }
    button.disabled = false; button.textContent = 'Put a copy back';
  };
  input.click();
}
