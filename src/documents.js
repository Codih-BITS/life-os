// Long documents. The app reads them on the device and sends their words in parts, so that a search can find the right page.
import { asWords } from '../public/shared/text.js';
import { bad, body, HttpError, json, str } from './http.js';

export const UNITS = ['page', 'slide', 'part'];
export const ROOM = 2500; // parts for each person. Every search compares all of them, and the free plan allows little computing.

/** A table of contents or an index names every subject but explains none. The words of one count for less when searching: the mark at the start says so. */
export function searchable(text) {
  const lines = text.split('\n'), listed = lines.filter((l) => /[\s.,…]\d{1,4}$/.test(l)).length;
  return (lines.length > 7 && listed > lines.length / 2 ? ' …' : '') + asWords(text);
}

/** What to store about a new long document, before its parts arrive. */
export async function newDocument(db, uid, { title, text, unit, opening, count }) {
  const item = { kind: 'Document', title: str(title, 200) || bad('Give it a title.'), body: str(text, 2000), url: null, description: str(opening, 600), due: 0, unit };
  if (!UNITS.includes(unit) || !item.description || !(Number.isSafeInteger(count) && count > 0)) bad('This document could not be read.');
  const [{ results: [same] }, { results: [{ n }] }] = await db.batch([
    db.prepare(`SELECT id, (SELECT COUNT(*) FROM parts WHERE user_id = ?1 AND memory_id = m.id) n FROM memories m WHERE user_id = ?1 AND unit <> '' AND title = ?2 AND description = ?3`).bind(uid, item.title, item.description),
    db.prepare('SELECT COUNT(*) n FROM parts WHERE user_id = ?').bind(uid),
  ]);
  if (same?.n >= count) bad('You already added this file.');
  if (same) await removeMemory(db, uid, same.id); // an earlier try that was cut short
  if (n - (same?.n ?? 0) + count > ROOM) bad('There is no room left for a document this long. Delete one you no longer need first.');
  return item;
}

export async function removeMemory(db, uid, id) {
  const results = await db.batch(['DELETE FROM parts WHERE memory_id = ? AND user_id = ?', 'DELETE FROM pictures WHERE memory_id = ? AND user_id = ?', 'DELETE FROM memories WHERE id = ? AND user_id = ?'].map((sql) => db.prepare(sql).bind(id, uid)));
  return results.at(-1);
}

/** /api/parts/<id of the memory>: adding parts, reading one page, and taking everything out for a download. */
export async function parts(request, db, url, uid) {
  const id = Number(/^\/api\/parts\/(\d+)$/.exec(url.pathname)?.[1] ?? 0), gone = () => { throw new HttpError(404, 'That item no longer exists.'); };
  if (!id) gone();
  const own = 'FROM parts WHERE user_id = ?1 AND memory_id = ?2';

  if (request.method === 'POST') {
    const { from, parts: list } = await body(request);
    if (!Number.isSafeInteger(from) || !Array.isArray(list) || !list.length || list.length > 20) bad('Send up to 20 parts at a time.');
    const rows = list.map((p) => {
      const text = str(p?.text, 2000);
      if (!text || !Number.isSafeInteger(p.page) || !Number.isSafeInteger(p.last) || p.page < 1 || p.last < p.page) bad('This document could not be read.');
      return [p.page, p.last, text, searchable(text)];
    });
    // Counting what is there makes it safe to send the same parts again when the answer got lost.
    const [added, now] = await db.batch([
      db.prepare(`INSERT INTO parts (user_id, memory_id, page, last, text, search) SELECT ?1, ?2, value ->> 0, value ->> 1, value ->> 2, value ->> 3 FROM json_each(?3)
        WHERE EXISTS (SELECT 1 FROM memories WHERE id = ?2 AND user_id = ?1 AND unit <> '') AND (SELECT COUNT(*) ${own}) = ?4 AND (SELECT COUNT(*) FROM parts WHERE user_id = ?1) <= ?5 ORDER BY key`)
        .bind(uid, id, JSON.stringify(rows), from, ROOM - rows.length),
      db.prepare(`SELECT COUNT(*) n ${own}`).bind(uid, id),
    ]);
    if (!added.meta.changes && now.results[0].n < from + rows.length) gone();
    return json({ ok: true });
  }
  if (request.method !== 'GET') throw new HttpError(405, 'Not allowed.');

  if (url.searchParams.has('from')) {
    const { results } = await db.prepare(`SELECT page, last, text ${own} ORDER BY page, id LIMIT 101 OFFSET ?3`).bind(uid, id, Number(url.searchParams.get('from')) || 0).all();
    return json({ parts: results.slice(0, 100), more: results.length > 100 });
  }
  const here = `(SELECT COALESCE(MAX(CASE WHEN page <= ?3 THEN page END), MIN(page)) ${own})`; // the first pages may be empty
  const [texts, around] = await db.batch([
    `SELECT id, page, last, text ${own} AND page = ${here} ORDER BY id`,
    `SELECT (SELECT MAX(page) ${own} AND page < ${here}) previous, (SELECT MIN(page) ${own} AND page > ${here}) next`,
  ].map((sql) => db.prepare(sql).bind(uid, id, Number(url.searchParams.get('page')) || 1)));
  if (!texts.results.length) gone();
  const { page, last } = texts.results[0];
  return json({ page, last, texts: texts.results.map((t) => [t.id, t.text]), ...around.results[0] });
}
