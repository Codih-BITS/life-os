// Reads what takeout.google.com gives: notes from Google Keep and playlists from YouTube.
import { asTag, titleOf } from '../shared/text.js';

const VIDEO = /^"?([\w-]{11})"?\s*,\s*"?(\d{4}-\d\d-\d\d[^",]*)/; // which video, and when it was added

/** Returns [{ name, items }], with items as importing takes them, or null if this is not from there. */
export async function readTakeout(entries) {
  const notes = { name: 'Google Keep notes', items: [] }, archived = { name: 'Archived Keep notes', items: [] }, playlists = [];
  for (const entry of entries) {
    if (/(^|\/)Keep\/[^/]+\.json$/i.test(entry.name)) {
      const note = await entry.text().then(JSON.parse).catch(() => null), item = note && !note.isTrashed && fromKeep(note);
      if (item) (note.isArchived ? archived : notes).items.push(item);
    } else if (/\.csv$/i.test(entry.name) && entry.size < 5e6) {
      const lines = (await entry.text()).split(/\r?\n/).filter((l) => l.trim()), found = lines.map((l) => VIDEO.exec(l)).filter(Boolean);
      if (!found.length || found.length < lines.length - 8) continue; // some other list. Older ones start with a few lines about the playlist
      const name = entry.name.split('/').at(-1).replace(/(-videos)?\.csv$/i, '');
      playlists.push({ name: `YouTube: ${name}`, items: found.map(([, id, at]) => ({ url: `https://www.youtube.com/watch?v=${id}`, title: '', tag: asTag(name), added: Date.parse(at) || 0 })) });
    }
  }
  const all = [notes, archived, ...playlists.sort((a, b) => b.items.length - a.items.length)].filter((g) => g.items.length);
  return all.length ? all : null;
}

/** A note that is only a link is saved as that page. The words of any other stay together, with the links in them. */
function fromKeep({ title, textContent, listContent, annotations, labels, createdTimestampUsec, userEditedTimestampUsec }) {
  const name = (title ?? '').trim(), added = Math.round((createdTimestampUsec || userEditedTimestampUsec || 0) / 1000), tags = (labels ?? []).map((l) => asTag(l.name ?? '')).filter(Boolean);
  const list = (listContent ?? []).filter((x) => x.text?.trim()).map((x) => `${x.isChecked ? '✓' : '•'} ${x.text.trim()}`).join('\n'), words = [(textContent ?? '').trim(), list].filter(Boolean).join('\n');
  const [link] = [words, ...(annotations ?? []).map((a) => a.url)].filter((x) => /^https?:\/\/\S+$/.test(x ?? ''));
  if (link && (!words || words === link)) return { url: link, title: name, tag: tags.join(' #'), added };
  if (!words && !name) return null;
  return { title: name || titleOf(words), text: [words || name, tags.map((t) => '#' + t).join(' ')].filter(Boolean).join('\n'), added };
}
