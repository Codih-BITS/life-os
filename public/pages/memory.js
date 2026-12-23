import { MEMORY_KINDS, WRITTEN } from '../shared/categories.js';
import { toDay } from '../shared/dates.js';
import { findTags, hasWords, searchWords, stripTags, titleOf } from '../shared/text.js';
import { copy, field, fileButton, h, marked, options, toast } from '../lib/dom.js';
import { openForm } from '../lib/dialog.js';
import { icon } from '../lib/icons.js';
import { hero, iconButton, nothing, tile } from '../lib/tiles.js';
import { dateText, plural, rupees } from '../shared/format.js';
import { add, call, keep, kept, LATER, refresh, S, savedCopy } from '../lib/store.js';
import { deadlineItem } from './deadlines.js';
import { decisionItem } from './decisions.js';
import { txItem } from './money.js';
import { pictureOf, placeName, readDocument, showPicture } from './reader.js';
import { todoItem } from './todo.js';

// What the page is showing. Kept here so it survives a redraw.
const view = { q: '', kind: '', tag: '' };
export const searchFor = (q) => Object.assign(view, { q: q.trim(), kind: '', tag: '' });
export const draftMemory = (text) => keep('draft', text); // on this device, so nothing half-written is lost
const LIST = 'memories?q=&kind=&tag='; // sw.js keeps this one for when there is no connection
let last = null; // the list that was on screen, so that coming back to this page does not start from nothing
let run = 0, changes = 0; // counted, to notice an answer that is out of date by the time it arrives
let showAgain = null; // draws the list on screen again, once new links have been read
let early = null; // what was found while typing, so that pressing Enter need not look for the words again
let asked = { about: '', box: null }; // the question answered above the results, kept while they are drawn again

/** Keeps that list right after a change, until the server's next answer. Without `change`, the item is gone. */
function update(id, change) {
  changes++;
  if (last) last.found.results = last.found.results.flatMap((m) => (m.id !== id ? [m] : change ? [{ ...m, ...change }] : []));
}

export function memoryPage() {
  const results = h('div', { class: 'stack' }, !view.q && h('p', { class: 'muted' }, 'Loading…'));
  const filters = h('div', { class: 'chips filters', role: 'group', 'aria-label': 'Filter' });
  const heading = h('h2', { 'aria-live': 'polite' }, 'Saved');
  const query = h('input', { id: 'memory-search', 'data-key': 'memory-search', type: 'search', value: view.q, placeholder: 'That website explaining how options pricing works', 'aria-label': 'Search your memory' });
  const box = saveBox(async () => { searchFor(''); query.value = query.defaultValue = ''; await show(); readNew(); });
  let tags = [];

  const drawFilters = () => {
    const key = document.activeElement?.dataset?.key;
    const chip = (name, value, label) => h('button', { type: 'button', class: 'chip', 'data-key': `f${name}${value}`, 'aria-pressed': view[name] === value ? 'true' : 'false',
      onclick: () => { view[name] = view[name] === value ? '' : value; drawFilters(); show(); } }, name === 'kind' && icon(value), label);
    filters.replaceChildren(...MEMORY_KINDS.map((k) => chip('kind', k, k)), ...[...new Set([...tags, view.tag].filter(Boolean))].map((t) => chip('tag', t, '#' + t)));
    if (key) filters.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
  };
  const pickTag = (tag) => { view.tag = tag; drawFilters(); show(); scrollTo(0, 0); };

  async function show() {
    clearTimeout(pause);
    const mine = ++run, since = changes, wanted = { ...view }, { q, kind, tag } = wanted, narrowed = q || kind || tag, path = 'memories?' + new URLSearchParams(wanted);
    // On a phone the save box comes first, except when looking for something.
    box.classList.toggle('first-on-phone', !narrowed);
    let found = last?.path === path ? last.found : null, complete = !!found;
    const settle = (answer) => {
      const text = JSON.stringify(answer);
      if (mine !== run || (last?.path === path && last.text === text)) return; // a newer search has started, or there is nothing new
      if (since !== changes) return show(); // asked before something was pinned, edited or deleted
      found = { ...answer, others: found?.others ?? null }; complete = true;
      last = { path, found, text };
      draw(found, wanted);
      if (found.unread > 0) readNew(true);
    };
    if (found) draw(found, wanted);
    else if (narrowed) { if (q) heading.textContent = 'Searching…'; results.setAttribute('aria-busy', 'true'); }
    else savedCopy('memories').then((saved) => saved && !complete && settle(saved));

    // What has the words themselves is known at once. Finding more by meaning takes the AI a second or two.
    if (q) (early?.path === path ? Promise.resolve(early.found) : call('GET', path + '&quick=1')).then((quick) => {
      if (mine !== run || (complete && JSON.stringify(quick.others) === JSON.stringify(found.others))) return;
      found = complete ? Object.assign(found, { others: quick.others }) : quick;
      draw(found, wanted, !complete);
    }).catch(() => { /* the full search says what is wrong */ });

    try { settle(await call('GET', path)); } catch (e) {
      const saved = narrowed && !complete && !e.status && await call('GET', LIST).catch(() => null);
      if (mine !== run || complete) return;
      complete = true;
      if (saved) return draw(searchHere(saved, wanted), wanted);
      heading.textContent = q ? 'Could not search' : 'Saved';
      results.removeAttribute('aria-busy');
      results.replaceChildren(h('p', { class: 'error' }, e.message));
    }
  }

  /** Shows what has the words themselves while someone is still typing. */
  let pause;
  const peek = () => {
    clearTimeout(pause);
    const wanted = { ...view, q: query.value.trim() }, path = 'memories?' + new URLSearchParams(wanted);
    if (wanted.q === view.q) return show();
    if (wanted.q.length > 1) pause = setTimeout(async () => {
      const mine = ++run;
      try { early = { path, found: await call('GET', path + '&quick=1') }; } catch { return; } // pressing Enter will say what is wrong
      if (mine !== run) return;
      box.classList.remove('first-on-phone');
      draw(early.found, wanted, 'typing');
    }, 300);
  };

  /** partly: more is still being looked for, or, while 'typing', can be. */
  function draw(found, { q, kind, tag }, partly = false) {
    const focused = results.contains(document.activeElement) && document.activeElement.dataset.key;
    const n = found.results.length, { deadlines = [], todos = [], transactions = [], total } = found.others ?? {};
    const group = (title, items) => (items.length ? [h('h3', {}, title), h('ul', { class: 'list tile' }, items)] : []);
    const latest = (items, now) => items.map((x) => now.find((y) => y.id === x.id) ?? x); // one may just have been ticked off
    const groups = [...group('Decisions', q ? matchingDecisions(q).map(decisionItem) : []), ...group('Deadlines', latest(deadlines, S.deadlines).map(deadlineItem)), ...group('To-dos', latest(todos, S.todos).map(todoItem)),
      ...group(total?.n > 1 ? `Payments: ${total.n} adding up to ${rupees(total.sum)}` : 'Payments', latest(transactions, S.transactions).map((t) => txItem(t)))];
    if (partly === true && !n && !groups.length) return;
    if (found.tags) { tags = found.tags; drawFilters(); }
    heading.textContent = partly === 'typing' ? (n ? `${plural(n, 'match', 'matches')} so far` : 'Nothing with these words') : partly ? 'Searching…' : !q ? 'Saved' : found.weak ? 'No close match. These are the nearest' : n ? plural(n, 'match', 'matches') : 'No matches';
    const items = h('ul', { class: q ? 'cards one' : 'cards' }, found.results.map((m) => memoryItem(m, q, pickTag)));
    const more = found.more && h('button', { onclick: async (e) => {
      e.target.disabled = true;
      try {
        const next = await call('GET', 'memories?' + new URLSearchParams({ q, kind, tag, before: items.lastChild.dataset.id }));
        items.append(...next.results.map((m) => memoryItem(m, q, pickTag)));
        found.results.push(...next.results); found.more = next.more;
        if (!next.more) e.target.remove();
      } catch (err) { toast(err.message); }
      e.target.disabled = false;
    } }, 'Show more');
    const empty = q ? 'Try describing it another way, or clear the filters.' : kind || tag ? 'Nothing saved with this filter.' : 'Nothing saved yet. Save your first link or note to start.';
    const note = found.savedAt ? 'No connection. Only the latest things you saved are here, matched by exact words.'
      : !found.smart ? 'Matching exact words only right now. Search by description is unavailable.'
        : found.unread > 0 && `Still reading ${plural(found.unread, 'new item')}. Those can only be found by exact words for now.`;
    results.removeAttribute('aria-busy');
    const about = JSON.stringify([q, kind, tag]), mayAnswer = n > 0 && !found.weak && !found.savedAt && (q.endsWith('?') || searchWords(q).length > 1);
    if (!mayAnswer) asked = { about: '', box: null }; else if (!partly && asked.about !== about) asked = { about, box: answerBox(q, () => last.found.results) };
    results.replaceChildren(...[mayAnswer && asked.about === about && asked.box, !partly && note && h('p', { class: 'small muted' }, note), partly === 'typing' && h('p', { class: 'small muted' }, 'Press Search to look by meaning too.'), n ? items : !partly && nothing('memory', empty), more, ...groups].filter(Boolean));
    if (focused) results.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }
  const search = () => { view.q = query.defaultValue = query.value.trim(); show(); };
  query.defaultValue = view.q;
  query.addEventListener('input', () => (query.value.trim() ? peek() : search()));
  drawFilters();
  show();
  showAgain = () => results.isConnected && show();
  return [
    hero('mind', h('h1', {}, 'Memory'), h('form', { class: 'quick wide', role: 'search', onsubmit: (e) => {
      e.preventDefault();
      if (matchMedia('(pointer: coarse)').matches) query.blur(); // puts the phone's keyboard away, so the results can be seen
      search();
    } }, icon('search'), query, h('button', { class: 'primary' }, 'Search')), filters),
    h('div', { class: 'cols wide-left' }, h('section', {}, heading, results), box)];
}

function saveBox(saved) {
  const text = h('textarea', { rows: 3, required: true, maxlength: 20000, 'aria-label': 'Save something', placeholder: 'Paste a link or write a note',
    value: kept('draft'), 'data-key': 'save', oninput: () => draftMemory(text.value) });
  const kind = h('select', { 'aria-label': 'Type', 'data-key': 'save-type' }, h('option', { value: '' }, 'Detect type'), options(WRITTEN));
  const button = h('button', { class: 'primary' }, 'Save');
  return tile('mind', null, 'Save something', null, h('form', { class: kept('draft') ? 'saver used' : 'saver', onfocusin: (e) => e.currentTarget.classList.add('used'), onsubmit: async (e) => {
    e.preventDefault();
    button.disabled = true; button.textContent = 'Saving…';
    try {
      const waits = await add('memories', { text: text.value, kind: kind.value });
      text.value = kind.value = ''; draftMemory('');
      toast(waits ? LATER : 'Saved to memory');
      if (!waits) await saved();
    } catch (err) { toast(err.message); }
    button.disabled = false; button.textContent = 'Save';
  } }, text, h('div', { class: 'actions save' }, kind, fileButton('Add files', { accept: 'image/*,.pdf,.docx,.pptx,.xlsx,.txt,.md,.html,.htm,.zip', multiple: true }, addFiles, 'attach'), button)),
  h('p', { class: 'small muted' }, 'Links, notes, ideas, code, pictures, PDFs, and Word, PowerPoint or Excel files. Add #tags if you like.'),
  h('details', { class: 'small' }, h('summary', {}, 'More ways to save'), h('div', { class: 'stack' },
    h('p', {}, h('b', {}, 'On a computer: '), 'paste a screenshot or drop files anywhere in LIFE OS.'),
    h('p', {}, h('b', {}, 'On Android: '), 'share things here from other apps, once LIFE OS is on your home screen.'),
    h('p', {}, h('b', {}, 'WhatsApp: '), 'open a chat, such as the one with yourself, then ⋮, More, Export chat and Without media. Choose LIFE OS, or save the file and add it.'),
    h('p', {}, h('b', {}, 'Bookmarks: '), 'in Chrome on a computer, open the Bookmark manager, then ⋮ and Export bookmarks. Add that file.'),
    h('p', {}, h('b', {}, 'Google Keep and YouTube playlists: '), 'choose them at ', h('a', { href: 'https://takeout.google.com', target: '_blank', rel: 'noopener noreferrer' }, 'takeout.google.com'), ', and add the zip that Google sends you.'),
    h('p', {}, h('b', {}, 'Many files at once: '), 'add them as a zip, such as a folder you download from Google Drive.'))));
}

/** Loaded when it is first needed. */
export async function addFiles(files) {
  let page;
  try { page = await import('./files.js'); } catch { return toast('This did not load. Check your connection and try again.'); }
  await page.addFiles(files);
}

/** Without a connection: looks through the saved copy of the latest items. */
function searchHere(saved, { q, kind, tag }) {
  const words = searchWords(q);
  const results = saved.results.filter((m) => (!kind || m.kind === kind) && (!tag || m.tags.includes(` ${tag} `)) && (!q || hasWords([m.title, m.description, m.body, m.url].join(' '), words)));
  return { ...saved, results, more: false, tags: null };
}

/** Offers to answer a question from what was found. A search that ends with "?" is answered without asking. */
function answerBox(q, found) {
  const box = h('section', { class: 'answer', tabindex: '-1', 'data-key': 'answer', 'aria-live': 'polite', 'aria-label': 'Answer' });
  const show = (...content) => { const inside = box.contains(document.activeElement); box.replaceChildren(...content); if (inside) box.focus({ preventScroll: true }); };
  const ask = async () => {
    show(h('p', { class: 'muted waiting' }, 'Reading what you saved…'));
    try {
      const from = found().flatMap((m) => (m.places?.length ? m.places.map((p) => [m.id, p.id]) : [[m.id, 0]])).slice(0, 8), { answer, sources } = await call('POST', 'answer', { q, from });
      if (!answer) return show(h('p', { class: 'muted' }, 'What you saved doesn’t seem to answer this. The closest matches are below.'));
      const source = (n) => { const s = sources[n - 1]; return h('button', { type: 'button', class: 'cite', 'aria-label': `Source ${n}: ${s.title}`, title: s.title, onclick: () => showSource(s, q) }, String(n)); };
      show(h('p', { class: 'said-so' }, answer.split(/ \[(\d+)\]/).map((part, i) => (i % 2 ? source(Number(part)) : part))),
        h('ol', { class: 'sources' }, sources.map((s) => h('li', {}, h('button', { type: 'button', class: 'plain', onclick: () => showSource(s, q) }, icon(s.kind), h('span', {}, s.title, s.place && h('span', { class: 'muted' }, `, ${placeName(s.unit, s.place).toLowerCase()}`)))))),
        h('p', { class: 'small muted' }, 'Written by AI from these. Check them if it matters.'));
    } catch (e) { show(h('p', { class: 'error' }, e.message), h('div', {}, h('button', { type: 'button', onclick: ask }, 'Try again'))); }
  };
  if (q.endsWith('?')) ask();
  else box.append(h('button', { type: 'button', 'data-key': 'ask', onclick: ask }, icon('Idea'), 'Answer from what I saved'), h('span', { class: 'small muted' }, 'Tip: end a search with ? and you get the answer straight away.'));
  return box;
}

/** A document opens at the page and a picture in full. Anything else is in the list under the answer. */
function showSource(m, q) {
  if (m.picture) return showPicture(m, q);
  if (m.unit) return readDocument(m, m.place, q);
  const card = document.querySelector(`.memory[data-id="${m.id}"]`);
  if (!card) return toast('That is no longer in your memory.');
  card.tabIndex = -1; card.addEventListener('blur', () => card.removeAttribute('tabindex'), { once: true });
  card.focus({ preventScroll: true }); card.scrollIntoView({ block: 'center' });
}

let reading = false, resumed = false;
/** Has the server read new items and the pages behind links, so they can be found by description. If the app is closed it carries on by itself, more slowly. */
export async function readNew(resuming = false) {
  if (reading || (resuming && resumed)) return;
  reading = resumed = true; // resumed once is enough: if that did not finish, the AI is not available
  try {
    for (let left = 1, rounds = 0; left && rounds < 2000 && !document.hidden; rounds++) {
      ({ left } = await call('POST', 'memories/index', {}));
      if (left > 2) await new Promise((r) => setTimeout(r, 800)); // leave room for other requests
    }
  } catch { /* the server's own clock continues */ }
  reading = false;
  showAgain?.();
}

function matchingDecisions(q) {
  const words = searchWords(q);
  return S.decisions.filter((d) => hasWords([d.title, d.choice, d.reason, d.prediction, d.outcome, d.lesson].join(' '), words)).slice(0, 5);
}

// Tags on their own line, or at the very end, are already listed under the note.
const LOOSE_TAGS = /^[ \t]*(?:#[\p{L}\p{N}_-]+[ \t]*)+$|(?:\s+#[\p{L}\p{N}_-]+)+\s*$/gmu;

/** The part of a note its title does not already show. */
function restOf(m, q) {
  if (m.passage) return `… ${m.passage.trim()} …`; // where a long document says it
  if (m.cut && q) return `… ${m.body.trim()} …`; // the part of a long text that matched
  if (m.kind === 'Code') return m.body;
  const body = (m.url ? m.body.replace(m.url, '') : m.body).replace(LOOSE_TAGS, '').trim();
  const [first, ...others] = body.split('\n');
  if (!body || stripTags(body) === m.title) return '';
  return titleOf(body) === m.title && stripTags(first).length <= 120 ? others.join('\n').trim() : body;
}

/** Where it is from says more than "Website". */
const from = (m) => (m.kind === 'Website' && m.url ? new URL(m.url).hostname.replace(/^www\./, '') : m.kind);

export function memoryItem(m, q = '', pickTag = null) {
  const rest = restOf(m, q), places = m.places?.length ? m.places : [undefined];
  const named = m.kind !== 'Code' || titleOf(m.body) !== m.title; // code without its own title speaks for itself
  const pin = iconButton('star', `Pin ${m.title}`, { class: 'tool star', 'data-key': 'mp' + m.id, 'aria-pressed': m.pinned ? 'true' : 'false', onclick: async () => {
    try { await call('PATCH', 'memories/' + m.id, { pinned: !m.pinned }); } catch (e) { return toast(e.message); }
    update(m.id, { pinned: !m.pinned });
    const next = memoryItem({ ...m, pinned: !m.pinned }, q, pickTag);
    document.querySelector(`.memory[data-id="${m.id}"]`)?.replaceWith(next); // the list may have been drawn again meanwhile
    next.querySelector('.star').focus();
  } });
  return h('li', { class: 'memory', 'data-id': m.id },
    h('div', { class: 'from' }, icon(m.kind), h('span', {}, `${from(m)} · ${dateText(toDay(new Date(m.created_at)), S.today)}`), pin),
    m.picture && h('button', { type: 'button', class: 'shot', 'data-key': 'mv' + m.id, 'aria-label': `Look at ${m.title}`, onclick: () => showPicture(m, q) }, h('img', { src: pictureOf(m, true), alt: '', loading: 'lazy', onerror: (e) => e.target.closest('.shot').remove() })),
    m.url ? h('a', { class: 'name', 'data-key': 'mo' + m.id, href: m.url, target: '_blank', rel: 'noopener noreferrer' }, marked(m.title, q)) : named && h('p', { class: 'name' }, marked(m.title, q)),
    m.description && !m.passage ? h('p', { class: 'small muted clamp' }, marked(m.description, q)) : m.picture && m.page_due > 0 && h('p', { class: 'small muted' }, 'Reading what it says…'),
    rest && (m.kind === 'Code' ? h('pre', { tabindex: '0', 'aria-label': 'Code' }, rest) : h('p', { class: 'clamp body' }, marked(rest, q))),
    h('div', { class: 'meta' },
      m.unit && places.map((p, i) => h('button', { class: 'page', 'data-key': `mr${m.id}-${i}`, 'aria-label': `Read ${p ? placeName(m.unit, p).toLowerCase() + ' of ' : ''}${m.title}`, onclick: () => readDocument(m, p, q) }, p ? placeName(m.unit, p) : 'Read')),
      m.tags.trim() && m.tags.trim().split(' ').map((t) => (pickTag ? h('button', { class: 'tag', onclick: () => pickTag(t) }, '#' + t) : h('span', { class: 'tag' }, '#' + t))),
      h('div', { class: 'tools' },
        !m.unit && !m.picture && (m.body || m.url) && iconButton('copy', `Copy ${m.title}`, { 'data-key': 'mc' + m.id, onclick: () => copy(async () => (m.cut ? (await call('GET', 'memories/' + m.id)).memory.body : m.body || m.url)) }),
        iconButton('edit', `Edit ${m.title}`, { 'data-key': 'm' + m.id, onclick: () => editMemory(m) }))));
}

export async function editMemory(m) {
  const loading = call('GET', 'memories/' + m.id);
  // Lists carry only the start of long texts, and saving that would lose the rest.
  if (m.cut) { try { m = (await loading).memory; } catch (e) { return toast(e.message); } }
  const title = h('input', { value: m.title, required: true, maxlength: 200 });
  const body = h('textarea', { value: m.body, rows: m.unit || m.picture ? 3 : 9, maxlength: 20000, class: m.kind === 'Code' && 'mono' });
  const kind = h('select', {}, options(WRITTEN));
  kind.value = m.kind;
  const related = h('div', {});
  loading.then(({ related: near }) => {
    if (near.length) related.append(h('h3', { class: 'small' }, 'Related'), h('ul', { class: 'related' }, near.map((r) => h('li', {}, h('button', { type: 'button', class: 'plain', onclick: () => editMemory(r) }, r.title)))));
  }).catch(() => {});
  openForm(['Saved memory', 'mind'], [m.picture && h('img', { class: 'shown', src: pictureOf(m, true), alt: '' }), m.url && h('a', { href: m.url, target: '_blank', rel: 'noopener noreferrer' }, m.url), field('Title', title), field(m.unit || m.picture ? 'Your notes and #tags' : m.kind === 'Document' ? 'Words from the document' : 'Your text', body), !m.picture && field('Type', kind), related], {
    save: async () => {
      const change = { title: title.value, body: body.value, kind: m.picture ? 'Picture' : kind.value };
      await call('PATCH', 'memories/' + m.id, change);
      update(m.id, { ...change, tags: ` ${findTags(change.body).join(' ')} ` });
    },
    remove: () => call('DELETE', 'memories/' + m.id).then(() => update(m.id)),
  });
}
