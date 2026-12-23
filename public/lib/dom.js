// Building blocks for the page. All text goes in as text nodes, never HTML:
// payees, email subjects and page titles are written by strangers.
import { searchWords, splitAtWords } from '../shared/text.js';
import { icon } from './icons.js';

const SVG = new Set(['svg', 'g', 'rect', 'line', 'path', 'circle']);

export function h(tag, props = {}, ...kids) {
  const el = SVG.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [name, x] of Object.entries(v)) el.style.setProperty(name, x); // written out as text, it would be refused (see _headers)
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}

/** Text with the searched words marked. */
export const marked = (text, q) => splitAtWords(text, searchWords(q)).map((part, i) => (i % 2 ? h('mark', {}, part) : part));
export const field = (label, input) => h('label', { class: 'field' }, label, input);
export const list = (items, empty) => (items.length ? h('ul', { class: 'list' }, items) : empty);
export const options = (values) => values.map((v) => h('option', { value: v }, v));

/** A list that shows the first few items and tucks the rest away. */
export function shortList(items, first, more) {
  if (items.length <= first + 1) return [h('ul', { class: 'list' }, items)];
  return [h('ul', { class: 'list' }, items.slice(0, first)),
    h('details', {}, h('summary', {}, more(items.length - first)), h('ul', { class: 'list' }, items.slice(first)))];
}

/** A button that opens the file picker. onpick gets the chosen files. */
export function fileButton(label, props, onpick, picture) {
  const input = h('input', { type: 'file', hidden: true, 'aria-label': label, ...props, onchange: () => { const files = [...input.files]; input.value = ''; if (files.length) onpick(files); } });
  return [h('button', { type: 'button', onclick: () => input.click() }, picture && icon(picture), label), input];
}

/** Empties a field while what it said is being saved, ready for the next, and puts it back if that fails. */
export async function handIn(input, save) {
  const text = input.value, say = (el, value) => { el.value = value; el.dispatchEvent(new Event('input')); };
  say(input, '');
  try { await save(); return true; } catch (e) {
    toast(e.message);
    const now = input.isConnected ? input : document.querySelector(`[data-key="${input.dataset.key}"]`); // the page may have been drawn again meanwhile
    if (now && !now.value) say(now, text);
    return false;
  }
}

const $toast = document.getElementById('toast');
let timer;
export function toast(message, action, label = 'Undo') {
  $toast.replaceChildren(message, ...(action ? [h('button', { class: 'plain', onclick: () => { $toast.classList.remove('show'); action(); } }, label)] : []));
  $toast.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => $toast.classList.remove('show'), action ? 7000 : 3500);
}

export async function copy(get) {
  try { await navigator.clipboard.writeText(await get()); toast('Copied'); } catch { toast('Could not copy. Select the text instead.'); }
}
export const copyButton = (get, props = {}) => h('button', { type: 'button', ...props, onclick: () => copy(get) }, 'Copy');
