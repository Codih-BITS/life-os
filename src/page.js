// Reads a web page well enough to find it again later: its title, its own description and its first paragraphs.
// Written with plain text searches because the free plan allows only 10 ms of computing per request.
import { concat } from './bytes.js';

const ENOUGH = 900, STEPS = [100000, 400000]; // most pages have said enough within the first step
const NAMED = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·', bull: '•' };

/** Turns "&amp;" and the like into characters, and tidies the spaces. */
export const clean = (s, max) => s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,6}));/gi, (all, dec, hex, name) => {
  if (name) return NAMED[name.toLowerCase()] ?? all;
  const n = dec ? Number(dec) : parseInt(hex, 16);
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
}).replace(/\s+/g, ' ').trim().slice(0, max);

// A ">" inside quotes does not end a tag. A "<" outside them means it never ended: without that rule, a page full of such tags takes for ever.
const REST = `(?:[^<>"']|"[^"]*"|'[^']*')*>`;
const TAG = new RegExp(`<[a-z/!]${REST}`, 'gi'), BREAK = new RegExp(`</?(?:br|div|li|td|p|h\\d)\\b${REST}`, 'gi'), HERE = new RegExp(`<[a-z]${REST}`, 'iy');
const tagAt = (html, i) => { HERE.lastIndex = i; return HERE.exec(html)?.[0] ?? ''; };

/** The words in a piece of HTML, without footnote marks like [1]. */
const plain = (html) => clean(html.replace(BREAK, ' ').replace(TAG, '').replace(/<[a-z/!][^<>]*(?:>|$)/gi, '').replace(/\[\d{1,3}\]/g, ''), 2000);

const [NAME, PROPERTY, CONTENT] = ['name', 'property', 'content'].map((n) => new RegExp(`\\s${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'));
const attribute = (tag, which) => { const m = which.exec(tag); return m ? m[1] ?? m[2] ?? m[3] : ''; };

const SKIP = /<(?:!--|(script|style|svg|noscript|template|nav|footer|aside|form|dialog)\b)/gi;
const AROUND = new Set(['nav', 'footer', 'aside', 'form', 'dialog']);

/** The page without its code, comments, menus and forms. */
function contentOf(html) {
  const kept = [], endless = new Set();
  let at = 0, m;
  SKIP.lastIndex = 0;
  while ((m = SKIP.exec(html))) {
    const tag = m[1]?.toLowerCase(), end = tag ? `</${tag}>` : '-->';
    if (endless.has(tag)) continue;
    const to = html.indexOf(end, m.index);
    if (to < 0 && AROUND.has(tag)) { endless.add(tag); continue; }
    kept.push(html.slice(at, m.index));
    at = SKIP.lastIndex = to < 0 ? html.length : to + end.length; // code that never ends goes to the end of the page
  }
  kept.push(html.slice(at));
  return kept.join('');
}

/** The start of the page's own text, leaving out what its description already says. */
function opening(html, known, complete) {
  const collect = (pieces) => {
    let text = '';
    for (const piece of pieces) {
      const line = plain(piece), start = line.slice(0, 60);
      if (line.length >= 40 && !/\S{80}/.test(line) && !known.includes(start) && !text.includes(start)) text += `${line} `;
      if (text.length >= ENOUGH) break;
    }
    return text;
  };
  const text = collect(paragraphs(html));
  if (!complete || text.length >= 200) return text;
  // Some older pages have no paragraphs, only text with line breaks.
  const all = collect(html.slice(0, 60000).split(/<br[^<>]*>\s*<br[^<>]*>|<\/(?:div|td|li|h\d)>/i));
  return all.length > text.length * 2 ? all : text;
}

function* paragraphs(html) {
  let left = 80000; // characters of HTML to look through, so an odd page cannot take for ever
  for (let i = html.indexOf('<p'); i >= 0 && left > 0; i = html.indexOf('<p', i + 2)) {
    if (!/[\s>]/.test(html[i + 2])) continue; // <pre>, <picture>
    const from = i + tagAt(html, i).length, rest = html.slice(from, from + 6000), end = rest.search(/<\/?p[\s>]/i);
    left -= 100 + (end < 0 ? rest.length : end);
    if (from > i) yield end < 0 ? rest : rest.slice(0, end);
  }
}

/** html: the start of a page. complete: there is no more of it to come. Either part of the answer can be empty. */
export function readHtml(html, complete = true) {
  html = contentOf(html);
  const cut = html.search(/<\/head|<body/i), head = cut < 0 ? html : html.slice(0, cut);
  const meta = {};
  for (let n = 0, i = head.indexOf('<meta'); i >= 0 && n < 200; n++, i = head.indexOf('<meta', i + 5)) {
    const tag = tagAt(head, i);
    if (!/description|og:title/i.test(tag)) continue;
    const name = (attribute(tag, PROPERTY) || attribute(tag, NAME)).toLowerCase(), content = clean(attribute(tag, CONTENT), 500);
    if (content.length > (meta[name]?.length ?? 0)) meta[name] = content;
  }
  // The longer one says more: some sites put only the page's name in one of them.
  const { description: own = '', 'og:description': shared = '' } = meta, about = shared.length > own.length ? shared : own;
  const at = head.search(/<title[\s>]/i), from = at + tagAt(head, at).length;
  const title = meta['og:title'] || (at < 0 ? '' : clean(head.slice(from, from + 500).split('<', 1)[0], 200));
  return { title: title.slice(0, 200), description: `${about} ${opening(cut < 0 ? '' : html.slice(cut), about, complete)}`.trim().slice(0, ENOUGH) };
}

/** A name from the address itself, for sites that turn readers away: ".../why-is-the-sky-blue-a64152b37c35". */
export function nameFromUrl(url) {
  const { hostname, pathname } = new URL(url), site = hostname.replace(/^www\./, '');
  let path = pathname;
  try { path = decodeURIComponent(pathname); } catch { /* keep it as it is */ }
  const words = path.split('/').map((part) => part.replace(/\.\w{2,5}$/, '').replace(/[-_+\s]+/g, ' ').replace(/ [\da-f]{8,}$/i, '').trim()).filter((part) => / /.test(part) && /\p{L}{3}/u.test(part));
  const best = words.reduce((a, b) => (b.length > a.length ? b : a), '');
  return best ? `${best[0].toUpperCase()}${best.slice(1, 150)} (${site})` : site;
}

// These sites describe a post when asked, and hide it from everything else.
const ASK = [
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'https://www.youtube.com/oembed'],
  [/(^|\.)vimeo\.com$/, 'https://vimeo.com/api/oembed.json'],
  [/(^|\.)(twitter|x)\.com$/, 'https://publish.x.com/oembed'],
  [/(^|\.)reddit\.com$/, 'https://www.reddit.com/oembed'],
];

async function askSite(api, url, signal) {
  const res = await fetch(`${api}?format=json&omit_script=1&url=${encodeURIComponent(url)}`, { signal });
  if (!res.ok) { await res.body?.cancel(); return null; }
  const { title, author_name: author, html } = await res.json();
  const by = author ? `By ${clean(String(author), 100)}` : '';
  if (title) return { title: clean(String(title), 200), description: by };
  const post = plain(/<p[^>]*>([\s\S]*?)<\/p>/.exec(String(html))?.[1] ?? ''); // a post on X has words but no title
  return post ? { title: post.length > 90 ? `${post.slice(0, 90).replace(/\s+\S*$/, '')}…` : post, description: [by, post.length > 90 && post].filter(Boolean).join('. ').slice(0, ENOUGH) } : null;
}

const SIGN_IN = /^(?:accounts|auth|login|signin|sso)\.|\/(?:login|log-in|signin|sign-in|sso)\b/i;
const asksToSignIn = (url) => { const { hostname, pathname } = new URL(url); return SIGN_IN.test(hostname) || SIGN_IN.test(pathname); };

async function readPage(url, signal) {
  const res = await fetch(url, { signal, headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 (compatible; link preview)' } });
  const type = res.headers.get('Content-Type') ?? '';
  // A sign-in page says nothing about the page behind it.
  if (!res.ok || !type.includes('text/html') || (asksToSignIn(res.url || url) && !asksToSignIn(url))) { await res.body?.cancel(); return {}; }
  const reader = res.body.getReader(), pieces = [];
  let size = 0, done = false, found = {};
  for (const step of STEPS) {
    try {
      while (!done && size < step) {
        const next = await reader.read();
        done = next.done;
        if (!done) { pieces.push(next.value); size += next.value.length; }
      }
    } catch { done = true; /* too slow or cut off: use what arrived */ }
    found = readHtml(decode(concat(...pieces), type), done || step === STEPS.at(-1));
    if (done || found.description.length >= ENOUGH) break;
  }
  reader.cancel().catch(() => {});
  // "Instagram" on every page of instagram.com is not a title.
  const { hostname, pathname } = new URL(url);
  if (pathname !== '/' && hostname.replace(/^www\./, '').startsWith(`${found.title.toLowerCase().replace(/\W/g, '')}.`)) found.title = '';
  return found;
}

function decode(bytes, type) {
  const label = /charset=["']?([\w-]+)/i.exec(type) ?? /charset=["']?([\w-]+)/i.exec(new TextDecoder().decode(bytes.subarray(0, 2000)));
  try { return new TextDecoder(label?.[1] ?? 'utf-8').decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}

/** What a link is about: { title, description }, or {} when the site gives nothing away. Never throws. */
export async function describePage(url) {
  const signal = AbortSignal.timeout(6000), host = new URL(url).hostname;
  try {
    const api = ASK.find(([site]) => site.test(host))?.[1];
    return (api && await askSite(api, url, signal)) || await readPage(url, signal);
  } catch (e) {
    console.warn('Could not read page', e.message);
    return {};
  }
}
