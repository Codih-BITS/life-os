// Reads the bookmarks file every browser can export. Folder names become tags.
import { asTag } from '../shared/text.js';

const TOP = /^(bookmarks?( bar| menu| toolbar)?|other bookmarks|mobile bookmarks|imported.*|favou?rites( bar)?|unread|read archive)$/i;

/** Returns [{ name, tag, links: [{ url, title, tag, added }] }], biggest folder first. */
export function readBookmarks(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const folders = new Map(), seen = new Set();
  for (const a of doc.querySelectorAll('a[href]')) {
    const url = a.getAttribute('href');
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const heading = a.closest('dl')?.parentElement?.querySelector(':scope > h3')?.textContent.trim() ?? '';
    const name = !heading || TOP.test(heading) ? '' : heading;
    if (!folders.has(name)) folders.set(name, { name, tag: asTag(name), links: [] });
    const { tag, links } = folders.get(name);
    links.push({ url, title: a.textContent.trim().slice(0, 200), tag, added: Number(a.getAttribute('add_date') ?? a.getAttribute('time_added')) * 1000 || 0 });
  }
  return [...folders.values()].sort((a, b) => b.links.length - a.links.length);
}
