import { h, toast } from './dom.js';
import { refresh } from './store.js';
import { iconButton } from './tiles.js';

const $dialog = document.getElementById('dialog');
let typed = false;
$dialog.addEventListener('input', () => { typed = true; });
const mayLeave = () => !typed || confirm('Discard what you typed?');
$dialog.addEventListener('cancel', (e) => { if (!mayLeave()) e.preventDefault(); });

export const dialogOpen = () => $dialog.open;
export const closeDialog = () => $dialog.close();

/** title: what it says, or [what it says, the area whose colour it takes]. Otherwise it takes the colour of the page. */
const named = (title) => [[title].flat()[0], [title].flat()[1] ?? document.getElementById('main')?.classList[0] ?? 'quiet'];

function show(form) {
  $dialog.replaceChildren(form);
  typed = false;
  if (!$dialog.open) $dialog.showModal();
  startOf(form).focus();
  $dialog.scrollTop = 0;
}

/** Where to start: the first thing to use or fill in, not the ×. On a phone the keyboard would cover half of the pop-up, so there only when something has to be typed. */
function startOf(form) {
  const first = [...form.querySelectorAll('input, select, textarea, button, a[href], [tabindex="0"]')].find((el) => !el.closest('.top') && !el.disabled && el.checkVisibility());
  const mustType = first?.matches('input, textarea') && first.required && !first.value;
  return first && (mustType || !matchMedia('(pointer: coarse)').matches) ? first : form.querySelector('h2');
}

const top = (title) => h('div', { class: 'top' }, h('h2', { id: 'dialog-title', tabindex: '-1' }, title), iconButton('close', 'Close this', { onclick: () => { if (mayLeave()) $dialog.close(); } }));

export function openDialog(title, ...content) {
  const [name, area] = named(title);
  show(h('div', { class: `stack roomy ${area}` }, top(name), content));
}

export async function whileBusy(fn) {
  const buttons = $dialog.querySelectorAll('button');
  buttons.forEach((b) => { b.disabled = true; });
  try { return await fn(); } finally { buttons.forEach((b) => { b.disabled = false; }); }
}

/** save and remove may return a message to show instead of the usual one. */
export function openForm(title, fields, { save, remove, saveLabel = 'Save', saved = 'Saved' }) {
  const [name, area] = named(title);
  const error = h('p', { class: 'error', role: 'alert' });
  const run = (fn, message) => whileBusy(async () => {
    let note;
    try { note = await fn(); } catch (e) { error.textContent = e.message; error.scrollIntoView({ block: 'nearest' }); return; }
    $dialog.close();
    toast(typeof note === 'string' ? note : message);
    await refresh();
  });
  show(h('form', { class: area, onsubmit: (e) => { e.preventDefault(); run(save, saved); } }, top(name), fields, error,
    h('div', { class: 'actions' }, h('button', { class: 'primary' }, saveLabel), h('button', { type: 'button', class: 'plain', onclick: () => { if (mayLeave()) $dialog.close(); } }, 'Cancel'),
      remove && h('button', { type: 'button', class: 'danger', onclick: () => { if (confirm('Delete this for good?')) run(remove, 'Deleted'); } }, 'Delete'))));
}
