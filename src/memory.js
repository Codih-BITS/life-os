// Memory: saving, searching by meaning and by words, and finding related things.
import { WRITTEN } from '../public/shared/categories.js';
import { asWords, enough, findTags, forms, searchWords, stripTags, titleOf } from '../public/shared/text.js';
import { clean, describePage, nameFromUrl } from './page.js';

const MODEL = '@cf/google/embeddinggemma-2';
export const DIMS = 256;

export function detectKind(url) {
  if (!url) return 'Note';
  const u = new URL(url);
  if (/(^|\.)(youtube\.com|youtu\.be|vimeo\.com)$/.test(u.hostname)) return 'Video';
  return /\.pdf$/i.test(u.pathname) ? 'Document' : 'Website';
}

export function firstUrl(text) {
  const raw = /\bhttps?:\/\/[^\s<>"']+/i.exec(text)?.[0].replace(/[),.;!?]+$/, '');
  return raw && URL.canParse(raw) ? raw : null;
}

// ---------- meaning vectors ----------

export function pack(vector) {
  const v = vector.slice(0, DIMS);
  const len = Math.hypot(...v) || 1;
  let max = 0;
  for (const x of v) max = Math.max(max, Math.abs(x / len));
  return btoa(String.fromCharCode(...v.map((x) => Math.round((x / len / (max || 1)) * 127) & 255)));
}

export function cosine(query, packed) {
  const raw = atob(packed);
  let dot = 0, size = 0, qSize = 0;
  for (let i = 0; i < raw.length; i++) {
    const b = (raw.charCodeAt(i) << 24) >> 24, q = query[i];
    dot += b * q; size += b * b; qSize += q * q;
  }
  return dot / (Math.sqrt(size * qSize) || 1);
}

/** Vectors for each text, or null when the AI is unavailable (running locally, or over the daily quota). */
async function embed(env, input) {
  try {
    const { data } = await env.AI.run(MODEL, { input, dimensions: DIMS });
    return data.map((d) => d.embedding);
  } catch (e) {
    console.warn('Embedding failed, using word search only:', e.message);
    return null;
  }
}

/** What the AI model reads for one memory. Measured: this form separates right from wrong answers best. */
export function gist({ title, description, body }) {
  // A note's title is usually its own first line, so do not say it twice.
  const text = [body.startsWith(title) ? '' : `${title}.`, description, body].filter(Boolean).join(' ');
  return `title: none | text: ${text.slice(0, 6000)}`;
}

/** Has the AI model read what it has not seen yet: memories first, then parts of long documents. Returns how many are left, or null when the model is unavailable. */
export async function embedMissing(env, uid) {
  const db = env.DB, unread = 'WHERE user_id = ?1 AND embedding IS NULL', ready = `${unread} AND (picture = '' OR page_due = 0)`; // a picture is read first
  const [{ results: memories }, { results: more }] = await db.batch([
    `SELECT id, title, description, body, search FROM memories ${ready} ORDER BY id DESC LIMIT 40`, `SELECT id, text FROM parts ${unread} ORDER BY id LIMIT 40`,
  ].map((sql) => db.prepare(sql).bind(uid)));
  const parts = more.slice(0, 40 - memories.length);
  if (!memories.length && !parts.length) return 0;
  const vectors = await embed(env, [...memories.map(gist), ...parts.map((p) => `title: none | text: ${p.text}`)]);
  if (!vectors) return null;
  const [,, left] = await db.batch([
    // Matching on the text too means an edit made in the meantime is not given a stale vector. Parts never change.
    db.prepare(`UPDATE memories SET embedding = x.value ->> 2 FROM json_each(?) x WHERE memories.id = x.value ->> 0 AND memories.search = x.value ->> 1 AND memories.user_id = ?`)
      .bind(JSON.stringify(memories.map((m, i) => [m.id, m.search, pack(vectors[i])])), uid),
    db.prepare(`UPDATE parts SET embedding = x.value ->> 1 FROM json_each(?) x WHERE parts.id = x.value ->> 0 AND parts.user_id = ?`)
      .bind(JSON.stringify(parts.map((p, i) => [p.id, pack(vectors[memories.length + i])])), uid),
    db.prepare(`SELECT (SELECT COUNT(*) FROM memories ${ready}) + (SELECT COUNT(*) FROM parts ${unread}) n`).bind(uid),
  ]);
  return left.results[0].n;
}

// ---------- saving ----------

/** What to store about something written or pasted. A file's text comes with a title, and the links in it are not what is being saved. */
export function fromText(text, { kind, title } = {}) {
  const link = title ? null : firstUrl(text), body = link && text === link ? '' : text, beside = link ? body.replace(link, '') : body;
  // The page behind a link is read afterwards (see readPages), so saving never waits for a slow site.
  return { kind: WRITTEN.includes(kind) ? kind : detectKind(link), title: title || (!link || /[\p{L}\p{N}]/u.test(stripTags(beside)) ? titleOf(beside) : nameFromUrl(link)),
    body, url: link, description: '', due: link && mayOpen(link) ? 1 : 0 };
}

/** The same for a bookmark. Null if its address is not a web page's. */
function fromBookmark({ url, title, tag }) {
  if (typeof url !== 'string' || url.length > 2000 || !/^https?:/i.test(url) || !URL.canParse(url)) return null;
  const kind = detectKind(url), named = clean(String(title ?? ''), 200);
  return { kind, title: named || new URL(url).hostname, body: findTags(`#${tag}`).slice(0, 5).map((t) => '#' + t).join(' '), url, description: '', due: (kind === 'Website' || !named) && mayOpen(url) ? 1 : 0 };
}

/** The columns worked out from the others. A # inside code or a document is rarely a tag, so in a document only the first line counts. The words of a long one (with a unit) are kept elsewhere. */
export function derived({ kind, title, description, body, url, unit }) {
  const tags = kind === 'Code' ? [] : findTags(kind === 'Document' && !unit ? body.split('\n')[0] : body);
  return { tags: tagText(tags), search: searchText({ title, description, body, url }) };
}

/** Adds many things at once, leaving out what is already saved. items: bookmarks [{ url, title, tag, added }] or things written [{ text, added }], which with a title are notes and never links */
export async function importItems(db, uid, items) {
  const rows = new Map();
  for (const item of items) {
    const text = typeof item?.text === 'string' && item.text.trim().slice(0, 20000), title = clean(String(item?.title ?? ''), 200), row = text ? fromText(text, { title }) : fromBookmark(item ?? {});
    if (!row || rows.has(row.url ?? row.body)) continue;
    const { added } = item, at = Number.isSafeInteger(added) && added > 0 && added < Date.now() ? added : Date.now();
    rows.set(row.url ?? row.body, { ...row, ...derived(row), at: new Date(at).toISOString() });
  }
  if (!rows.size) return 0;
  const result = await db.prepare(`INSERT INTO memories (kind, title, body, url, tags, search, created_at, page_due, user_id)
    SELECT value ->> 'kind', value ->> 'title', value ->> 'body', value ->> 'url', value ->> 'tags', value ->> 'search', value ->> 'at', value ->> 'due', ?1 FROM json_each(?2) x
    WHERE NOT EXISTS (SELECT 1 FROM memories m WHERE m.user_id = ?1 AND m.url = x.value ->> 'url')
      AND (x.value ->> 'url' IS NOT NULL OR x.value ->> 'body' NOT IN (SELECT body FROM memories WHERE user_id = ?1 AND url IS NULL)) ORDER BY x.key`).bind(uid, JSON.stringify([...rows.values()])).run();
  return result.meta.changes;
}

// ---------- links ----------

// Opening one of these could do something, not just show something.
const ACTS = /\/(?:unsubscribe|confirm|verify|reset|invite|logout|signout|delete)(?:-(?:email|password|account))?(?:[/?]|$)|[?&](?:token|code|key|otp)=/i;
export const mayOpen = (url) => !ACTS.test(url);

/** Reads the pages behind new links, two at a time to stay within the computing limit. Returns how many still need work. */
export async function readPages(env, uid) {
  // Marked as read first, so one that goes wrong is not tried again for ever.
  const { results } = await env.DB.prepare(`UPDATE memories SET page_due = 0 WHERE id IN (SELECT id FROM memories WHERE user_id = ? AND page_due = 1 AND picture = '' ORDER BY id DESC LIMIT 2)
    RETURNING id, title, description, body, url, search`).bind(uid).all();
  await Promise.all(results.map(async (m) => {
    const page = await describePage(m.url);
    if (!page.title && !page.description) return;
    // A name someone chose stays. One made up from the address or from what was written next to the link does not.
    const madeUp = [nameFromUrl(m.url), new URL(m.url).hostname, m.body.includes(m.url) && titleOf(m.body.replace(m.url, ''))].includes(m.title);
    const title = page.title && madeUp ? page.title : m.title;
    // Matching on the text too, so an edit made in the meantime wins.
    await env.DB.prepare('UPDATE memories SET title = ?, description = ?, search = ?, embedding = NULL WHERE id = ? AND search = ? AND user_id = ?')
      .bind(title, page.description ?? '', searchText({ ...m, title, description: page.description }), m.id, m.search, uid).run();
  }));
  const { n } = await env.DB.prepare("SELECT COUNT(*) n FROM memories WHERE user_id = ? AND page_due = 1 AND picture = ''").bind(uid).first();
  return n + results.length; // the ones just read are for the AI model to read next
}

// ---------- searching ----------

// Measured with the live model on 140 searches over real pages and notes: right answers mostly score 0.71 to 0.87, unrelated ones 0.60 to 0.71.
const CLOSE = 0.71, RELATED = 0.745, SPREAD = 0.06, MOSTLY = 0.55, IN_TITLE = 0.3, ONLY_LISTED = 0.9;

/**
 * rows: [{ id, part, embedding, hits }], one for each memory (part 0) and one for each part of a long document, under the same id.
 * Bit k of hits says that word k is in the text, bit k + 8 that it is in the title, and bit 16 that this is a table of contents or the like.
 * Returns found: [{ id, parts }], best first, with up to three parts that match best, on different pages. weak means nothing truly matched and these are only the nearest.
 */
export function rank(rows, queryVector, words) {
  // A rare word says more about what is wanted than a common one.
  const seen = Array(words).fill(0);
  for (const { hits } of rows) if (hits) for (let k = 0; k < words; k++) seen[k] += hits >> k & 1;
  const weights = seen.map((n) => Math.log(1 + rows.length / (n || 1))), total = weights.reduce((a, b) => a + b, 0) || 1;

  // There can be thousands of rows and little computing time, so only what could end up on screen is kept.
  const byId = new Map();
  let nearest = 0;
  for (const { id, part = 0, page = 0, embedding, hits } of rows) {
    let byWord = 0;
    if (hits) for (let k = 0; k < words; k++) if (hits >> k & 1) byWord += weights[k] / total * (hits >> (k + 8) & 1 ? 1 + IN_TITLE : 1);
    if (hits >> 16 & 1) byWord *= ONLY_LISTED;
    const byMeaning = queryVector && embedding ? cosine(queryVector, embedding) : 0, score = byMeaning + byWord * 0.15;
    if (byMeaning > nearest) nearest = byMeaning;
    const m = byId.get(id), maybe = byWord >= MOSTLY || byMeaning >= CLOSE;
    if (m && !maybe && m.score >= score) continue;
    const one = { part, page, byWord, byMeaning, score };
    if (!m) byId.set(id, { id, score, byWord, first: one, maybe: maybe ? [one] : [] });
    else {
      if (maybe) m.maybe.push(one);
      if (score > m.score) { m.score = score; m.first = one; }
      if (byWord > m.byWord) m.byWord = byWord;
    }
  }
  const all = [...byId.values()].sort((a, b) => b.score - a.score);
  const good = all.filter((m) => {
    m.maybe = m.maybe.filter((p) => p.byWord >= MOSTLY || p.byMeaning >= nearest - SPREAD).sort((a, b) => b.score - a.score || a.part - b.part);
    return m.maybe.length;
  });
  const eachPageOnce = (parts) => parts.filter((p, i) => parts.findIndex((x) => x.page === p.page) === i).slice(0, 3);
  // What has the words comes first, in an order that needs no AI: those are on screen before the rest is known, and should stay put.
  const said = good.filter((m) => m.byWord >= MOSTLY).sort((a, b) => b.byWord - a.byWord || b.id - a.id).slice(0, 20), meant = good.filter((m) => m.byWord < MOSTLY).slice(0, 10);
  if (good.length) return { found: [...said, ...meant].map((m) => ({ id: m.id, parts: eachPageOnce(m.maybe).map((p) => p.part) })), weak: false };
  return { found: all.filter((m) => m.score > 0.4 || m.byWord > 0).slice(0, 3).map((m) => ({ id: m.id, parts: [m.first.part] })), weak: true };
}

const tagText = (tags) => (tags.length ? ` ${tags.join(' ')} ` : '');
export const searchText = ({ title, description, body, url }) => asWords([title, description, body, url].filter(Boolean).join(' '));

const PAGE = 30, LONG = 1500, PREVIEW = 300;
const COLUMNS = 'id, kind, title, url, tags, pinned, unit, picture, page_due, created_at';
// Lists carry only the start of long texts. `cut` tells the app there is more to fetch.
const START = `${COLUMNS}, substr(description, 1, ${PREVIEW}) description, substr(body, 1, ${LONG}) body, length(body) > ${LONG} cut`;

/** quick: what has the words themselves, here and in the other lists, without waiting for the AI to read the search. */
export async function searchMemories(env, uid, { q, kind, tag, before, quick = false }) {
  const where = ['user_id = ?'], values = [uid];
  if (kind) { where.push('kind = ?'); values.push(kind); }
  if (tag) { where.push('instr(tags, ?) > 0'); values.push(` ${tag.toLowerCase()} `); }
  const filter = where.join(' AND ');

  if (!q) {
    const pageFilter = before ? ' AND pinned = 0 AND id < ?' : '';
    const [list, tags] = await env.DB.batch([
      env.DB.prepare(`SELECT ${START} FROM memories WHERE ${filter}${pageFilter} ORDER BY pinned DESC, id DESC LIMIT ${PAGE + 1}`).bind(...values, ...(before ? [before] : [])),
      env.DB.prepare("SELECT tags FROM memories WHERE user_id = ? AND tags <> ''").bind(uid),
    ]);
    const counts = {};
    for (const row of tags.results) for (const t of row.tags.trim().split(' ')) counts[t] = (counts[t] ?? 0) + 1;
    return { results: list.results.slice(0, PAGE), more: list.results.length > PAGE, smart: true, weak: false,
      tags: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t]) => t) };
  }

  const words = searchWords(q), { marks, has } = wordTests(words), embedding = quick ? "'' embedding" : 'embedding';
  const bits = (text) => marks.map((m, k) => `(${has(text, m)} << ${k})`).join(' + ') || '0';
  const [vectors, [memories, parts], others] = await Promise.all([
    quick ? null : embed(env, [`task: search result | query: ${q}`]),
    env.DB.batch([
      env.DB.prepare(`SELECT id, 0 part, ${embedding}, ${bits('search')} hits, ${bits('substr(search, 1, length(title) + 2) || tags')} named FROM memories WHERE ${filter}`).bind(...words.flatMap(forms), ...values),
      env.DB.prepare(`SELECT memory_id id, id part, page, ${embedding}, ${bits('search')} + (substr(search, 1, 2) = ' …' << 16) hits FROM parts WHERE user_id = ?`).bind(...words.flatMap(forms), uid),
    ]),
    !quick || kind || tag || !words.length ? null : elsewhere(env.DB, uid, words),
  ]);
  // The title and tags of a document say something about each of its parts.
  const named = new Map(memories.results.map((m) => [m.id, m.named])), rows = [...memories.results, ...parts.results.filter((p) => named.has(p.id))];
  for (const r of rows) r.hits |= named.get(r.id) | named.get(r.id) << 8;
  const { found, weak } = rank(rows, vectors?.[0], words.length);
  if (quick && weak) found.length = 0;
  const longest = words.reduce((a, b) => (b.length > a.length ? b : a), '');
  return { results: await byIds(env, uid, found, longest && forms(longest)[0].trim()), smart: !!vectors, weak: weak && found.length > 0, more: false, others,
    unread: new Set(rows.filter((r) => r.embedding === null).map((r) => r.id)).size };
}

/** SQL that looks for words, with their forms as the first parameters: marks says which parameters belong to each word. */
function wordTests(words) {
  let n = 0;
  return { marks: words.map((w) => forms(w).map(() => `?${++n}`)), has: (text, marks) => `(${marks.map((m) => `instr(${text}, ${m}) > 0`).join(' OR ')})` };
}

// The same form as asWords, near enough, for text that is not stored in it.
const spaced = (text) => [..."()[],.:;/&!?-_@'\"\n"].reduce((sql, c) => `replace(${sql}, char(${c.charCodeAt(0)}), ' ')`, `' ' || lower(${text}) || ' '`);

/** Deadlines, to-dos and payments containing more than half of the words, including ones finished long ago. */
async function elsewhere(db, uid, words) {
  const { marks, has } = wordTests(words), owner = `?${marks.flat().length + 1}`;
  const matching = (table, text) => `WITH spread AS MATERIALIZED (SELECT id, ${spaced(text)} words FROM ${table} WHERE user_id = ${owner}),
    found AS (SELECT id FROM spread WHERE ${marks.map((m) => has('words', m)).join(' + ')} >= ${enough(words)})`;
  const spent = matching('transactions', "note || ' ' || payee || ' ' || COALESCE(category, '')");
  const [deadlines, todos, transactions, total] = await db.batch([
    `${matching('deadlines', "title || ' ' || notes")} SELECT * FROM deadlines WHERE id IN found ORDER BY due_day DESC LIMIT 5`,
    `${matching('todos', 'title')} SELECT * FROM todos WHERE id IN found ORDER BY id DESC LIMIT 5`,
    `${spent} SELECT * FROM transactions WHERE id IN found ORDER BY day DESC, at DESC LIMIT 5`,
    `${spent} SELECT COUNT(*) n, COALESCE(SUM(amount), 0) sum FROM transactions WHERE id IN found AND direction = 'out'`,
  ].map((sql) => db.prepare(sql).bind(...words.flatMap(forms), uid)));
  return { deadlines: deadlines.results, todos: todos.results, transactions: transactions.results, total: total.results[0] };
}

/** Memories in the given order: found is [{ id, parts }]. From a long text, the piece around `word` is shown. A long document also says on which pages it was found. */
async function byIds(env, uid, found, word = '') {
  if (!found.length) return [];
  const piece = (text) => `substr(${text}, max(1, instr(lower(${text}), ?1) - 80), 400)`, chosen = 'WHERE id IN (SELECT value FROM json_each(?2)) AND user_id = ?3';
  const [memories, parts] = await env.DB.batch([
    env.DB.prepare(`SELECT ${COLUMNS}, length(body) > ${LONG} cut, CASE WHEN length(body) > ${LONG} THEN ${piece('body')} ELSE body END body,
      CASE WHEN instr(lower(description), ?1) > 200 THEN '… ' || substr(description, instr(lower(description), ?1) - 80, ${PREVIEW}) ELSE substr(description, 1, ${PREVIEW}) END description
      FROM memories ${chosen}`).bind(word, JSON.stringify(found.map((f) => f.id)), uid),
    env.DB.prepare(`SELECT id, page, last, ${piece('text')} text FROM parts ${chosen}`).bind(word, JSON.stringify(found.flatMap((f) => f.parts)), uid),
  ]);
  const part = new Map(parts.results.map((p) => [p.id, p])), byId = new Map(memories.results.map((m) => [m.id, m]));
  return found.filter((f) => byId.has(f.id)).map((f) => ({ ...byId.get(f.id), passage: part.get(f.parts[0])?.text, places: f.parts.flatMap((p) => { const { id, page, last } = part.get(p) ?? {}; return id ? [{ id, page, last }] : []; }) }));
}

/** A query for one old memory a day, so good things do not stay buried. */
export function resurfaced(db, uid, today) {
  const old = 'user_id = ?1 AND created_at < ?2';
  return db.prepare(`SELECT ${START} FROM memories WHERE ${old} ORDER BY id LIMIT 1 OFFSET (SELECT ?3 % MAX(1, COUNT(*)) FROM memories WHERE ${old})`)
    .bind(uid, new Date(Date.now() - 14 * 864e5).toISOString(), Math.floor(Date.parse(today) / 864e5));
}

/** One memory in full, with the ones closest in meaning. Null if it is not this person's. */
export async function openMemory(env, uid, id) {
  const [own, all] = await env.DB.batch([
    env.DB.prepare(`SELECT ${COLUMNS}, description, body FROM memories WHERE id = ? AND user_id = ?`).bind(id, uid),
    env.DB.prepare('SELECT id, embedding FROM memories WHERE user_id = ? AND embedding IS NOT NULL').bind(uid),
  ]);
  const memory = own.results[0];
  return memory ? { memory, related: await relatedTo(env, uid, id, all.results) } : null;
}

async function relatedTo(env, uid, id, results) {
  const self = results.find((r) => r.id === id);
  if (!self) return [];
  const raw = atob(self.embedding);
  const vector = Array.from(raw, (c) => (c.charCodeAt(0) << 24) >> 24);
  const close = results.filter((r) => r.id !== id).map((r) => ({ id: r.id, score: cosine(vector, r.embedding) }))
    .filter((r) => r.score >= RELATED).sort((a, b) => b.score - a.score).slice(0, 3);
  return byIds(env, uid, close.map((r) => ({ id: r.id, parts: [] })));
}
