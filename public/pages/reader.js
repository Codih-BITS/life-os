// Reading a long document here, a page at a time (its words are kept in parts, see lib/passages.js), and looking at a picture.
import { closeDialog, openDialog } from '../lib/dialog.js';
import { copyButton, h, marked, toast } from '../lib/dom.js';
import { call } from '../lib/store.js';

// The date is there because a number can be used again once something is deleted, and browsers keep pictures.
export const pictureOf = (m, small = false) => `/api/pictures/${m.id}?${small ? 'small&' : ''}saved=${Date.parse(m.created_at)}`;

export function showPicture(m, q = '') {
  const [width, height] = m.picture.split('x'), words = h('div', { class: 'stack tight' });
  const frame = h('button', { type: 'button', class: 'look', 'aria-pressed': 'false', 'aria-label': `Full size: ${m.title}`, title: 'Full size', onclick: () => frame.setAttribute('aria-pressed', frame.getAttribute('aria-pressed') === 'false') },
    h('img', { src: pictureOf(m), alt: '', width, height, onerror: () => frame.replaceWith(h('p', { class: 'muted' }, 'The picture could not be loaded. Check your connection.')) }));
  openDialog([m.title, 'mind'], frame, words, h('div', { class: 'actions' }, h('a', { class: 'button', href: pictureOf(m), download: `${m.title.replace(/[\\/:*?"<>|]+/g, ' ')}.webp` }, 'Download'), h('button', { type: 'button', class: 'plain', onclick: closeDialog }, 'Close')));
  call('GET', 'memories/' + m.id).then(({ memory }) => {
    const [about, ...rest] = memory.description.split('\n\n'), text = rest.join('\n\n');
    words.append(...[about ? h('p', {}, marked(about, q)) : memory.page_due > 0 && h('p', { class: 'muted' }, 'Not read yet. That usually takes a few seconds.'),
      text && h('details', { open: !!q }, h('summary', {}, 'Words in this picture'), h('div', { class: 'stack tight' }, h('p', { class: 'body said' }, marked(text, q)), h('div', {}, copyButton(() => text))))].filter(Boolean));
  }).catch(() => {});
}

/** "Page 12", or "Slides 3–6" for a few short ones that were joined. */
export const placeName = (unit, { page, last }) => unit[0].toUpperCase() + unit.slice(1) + (last > page ? `s ${page}–${last}` : ` ${page}`);

/** place: { page, id } from a search, where id is the part that matched. */
export async function readDocument(m, place = { page: 1 }, q = '') {
  let shown;
  const where = h('p', { class: 'small muted', role: 'status' }), text = h('div', { class: 'reading', tabindex: '0', role: 'group', 'aria-label': 'Text' });
  const turn = (name, to) => h('button', { type: 'button', onclick: () => go(shown[to]).catch((e) => { where.textContent = e.message; }) }, name);
  const previous = turn('Previous', 'previous'), next = turn('Next', 'next');
  const go = async (page) => {
    shown = await call('GET', `parts/${m.id}?page=${page}`);
    where.textContent = placeName(m.unit, shown);
    text.replaceChildren(...shown.texts.map(([id, part]) => h('p', { class: id === place.id && 'here' }, marked(part, q))));
    text.scrollTop = 0;
    const pressed = document.activeElement;
    previous.disabled = shown.previous === null; next.disabled = shown.next === null;
    if (pressed?.disabled) (pressed === next ? previous : next).focus();
  };
  try { await go(place.page); } catch (e) { return toast(e.message); }
  openDialog([m.title, 'mind'], where, text, h('div', { class: 'actions' }, previous, next, copyButton(() => shown.texts.map(([, part]) => part).join('\n')), h('button', { type: 'button', class: 'plain', onclick: closeDialog }, 'Close')));
  text.querySelector('.here')?.scrollIntoView({ block: 'nearest' });
}
