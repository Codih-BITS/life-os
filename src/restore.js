// Puts back what was saved in Memory, from a downloaded copy.
import { MEMORY_KINDS } from '../public/shared/categories.js';
import { ROOM as PARTS, UNITS } from './documents.js';
import { bad, json, str, when } from './http.js';
import { derived } from './memory.js';
import { keepPicture, newPicture, ROOM as PICTURES } from './pictures.js';

/** Checks one saved thing from the file. Tags and search words are worked out again, never taken from the file. */
function memoryRow(r) {
  const row = { kind: r.kind, title: str(r.title, 200) || bad('A saved thing in the file has no title.'), body: str(r.body, 20000), url: r.url ?? null, description: str(r.description, 20000), unit: r.unit || '', picture: r.picture || '' };
  if (!MEMORY_KINDS.includes(row.kind) || (row.kind === 'Picture') !== !!row.picture) bad('A saved thing in the file has an unknown type.');
  if (row.url !== null && (typeof row.url !== 'string' || row.url.length > 20000 || !/^https?:/i.test(row.url) || !URL.canParse(row.url))) bad('A link in the file is not valid.');
  if (row.unit && !UNITS.includes(row.unit)) bad('A document in the file could not be read.');
  if (row.picture && !/^\d{1,5}x\d{1,5}$/.test(row.picture)) bad('A picture in the file could not be read.');
  return { ...row, ...derived(row), pinned: r.pinned ? 1 : 0, page_due: r.page_due ? 1 : 0, created_at: when(r.created_at) ?? bad('A saved thing in the file has no date.') };
}
// A title is not part of this, because reading a page or a picture can change it.
const keyOf = (m) => JSON.stringify([m.created_at, m.url, m.body]);

/**
 * check: only say which rows are missing here, and how much room there is.
 * Otherwise adds the missing ones and returns the id of every row. The app then sends the parts of a document to that id.
 */
export async function restoreMemories(db, uid, rows, check, most) {
  const checked = rows.map((r) => memoryRow(r && typeof r === 'object' ? r : {}));
  const [{ results: here }, { results: [has] }] = await db.batch([
    db.prepare(`SELECT id, created_at, url, body, (SELECT COUNT(*) FROM parts WHERE user_id = ?1 AND memory_id = m.id) parts FROM memories m
      WHERE user_id = ?1 AND created_at IN (SELECT value FROM json_each(?2))`).bind(uid, JSON.stringify(checked.map((m) => m.created_at))),
    db.prepare(`SELECT COUNT(*) n, COUNT(CASE WHEN picture <> '' THEN 1 END) pictures, (SELECT COUNT(*) FROM parts WHERE user_id = ?1) parts FROM memories WHERE user_id = ?1`).bind(uid),
  ]);
  const known = new Map(here.map((m) => [keyOf(m), m]));
  if (check) {
    // A document whose parts did not all arrive the last time is not done yet.
    const missing = checked.flatMap((m, i) => { const old = known.get(keyOf(m)); return old && !(m.unit && old.parts < rows[i].count) ? [] : [i]; });
    return json({ new: missing.length, missing, room: Math.max(0, most - has.n), parts: PARTS - has.parts, pictures: PICTURES - has.pictures });
  }

  const statements = [], places = new Map(); // where the answer for each new row will be
  for (const [i, m] of checked.entries()) {
    if (known.has(keyOf(m)) || places.has(keyOf(m))) continue;
    const [width, height] = m.picture.split('x').map(Number), files = m.picture && (await newPicture(db, uid, { title: m.title, text: '', picture: { ...rows[i].file, width, height } })).files;
    places.set(keyOf(m), statements.length);
    const cols = Object.keys(m);
    statements.push(db.prepare(`INSERT INTO memories (${cols.join(', ')}, user_id) VALUES (${cols.map(() => '?').join(', ')}, ?)`).bind(...Object.values(m), uid));
    if (files) statements.push(keepPicture(db, uid, files));
  }
  if (has.n + places.size > most) bad('Memory is full. Delete something first.');
  const results = statements.length ? await db.batch(statements) : [];
  return json({ added: places.size, ids: checked.map((m) => known.get(keyOf(m))?.id ?? results[places.get(keyOf(m))].meta.last_row_id) });
}
