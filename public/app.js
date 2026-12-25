// The shell: signing in, moving between pages, and drawing.
import { h, toast } from './lib/dom.js';
import { closeDialog, dialogOpen } from './lib/dialog.js';
import { icon } from './lib/icons.js';
import { logo } from './lib/logo.js';
import { wear } from './lib/look.js';
import { openQuick } from './lib/quick.js';
import { hourNow, skyAt } from './lib/sky.js';
import { call, catchUp, connect, forget, kept, load, open, refresh, S, sendWaiting, showMonth, waiting } from './lib/store.js';
import { connectPage } from './pages/connect.js';
import { deadlinesPage, openDeadlines } from './pages/deadlines.js';
import { decisionsPage, toDecide, toReview } from './pages/decisions.js';
import { addFiles, draftMemory, memoryPage } from './pages/memory.js';
import { ask, moneyPage, toLabel } from './pages/money.js';
import { overview } from './pages/overview.js';
import { clock, plural } from './shared/format.js';
import { addDays, IST_OFFSET } from './shared/dates.js';
import { openTodos, todoPage } from './pages/todo.js';

wear(kept('look'));
const $app = document.getElementById('app');
// name, what draws it, and the class that gives it its colour
const PAGES = {
  overview: ['Today', overview, 'quiet'],
  deadlines: ['Deadlines', deadlinesPage, 'plan'],
  todo: ['To-do', todoPage, 'plan'],
  money: ['Money', moneyPage, 'money'],
  memory: ['Memory', memoryPage, 'mind'],
  decisions: ['Decisions', decisionsPage, 'choice'],
  connect: ['Connect', () => connectPage(signOut), 'quiet'],
};
const currentPage = () => { const p = location.hash.slice(1); return PAGES[p] ? p : 'overview'; };

let drawn = null, shown = '', before = new Map(); // the state and the page now on screen, and what its fields said at first
const fields = () => [...$app.querySelectorAll('input:not([type=checkbox], [type=radio], [type=file]), select, textarea')];
const keyed = (key) => document.querySelector(`[data-key="${CSS.escape(key)}"]`);
// A search box has changed once it says something other than what was last searched for.
const changed = (el) => el.value !== (el.type === 'search' ? el.defaultValue : before.get(el) ?? '');

function render() {
  drawn = S;
  const page = currentPage(), area = PAGES[page][2], active = document.activeElement;
  const key = active?.dataset?.key, caret = [active?.selectionStart, active?.selectionEnd];
  const typed = page === shown ? fields().filter((el) => el.dataset.key && changed(el)).map((el) => [el.dataset.key, el.value]) : [];
  const [top, ...rest] = PAGES[page][1]();
  const main = h('main', { id: 'main', tabindex: '-1', class: page === shown ? area : `${area} enter` }, top, S.savedAt && offlineNote(), rest);
  shown = page;
  document.title = page === 'overview' ? 'LIFE OS' : `${PAGES[page][0]} · LIFE OS`;
  const soon = openDeadlines().filter((d) => d.due_day < addDays(S.today, 7)).length, asks = { money: toLabel().length, decisions: toReview().length + toDecide().length };
  const counts = { deadlines: soon, todo: openTodos().length, ...asks };
  const link = (id, more = '') => h('a', { href: '#' + id, class: `${PAGES[id][2]} ${more}`, 'aria-current': id === page && 'page', 'data-count': counts[id] || null, 'data-dot': asks[id] > 0 }, icon(id === 'overview' ? 'today' : id), PAGES[id][0]);
  $app.replaceChildren(
    h('header', { class: 'side' }, h('a', { class: 'brand', href: '#overview' }, logo(), 'LIFE OS'),
      h('button', { class: 'plus', title: 'Add or find anything (Ctrl K)', 'aria-keyshortcuts': 'Control+K', 'data-key': 'plus', onclick: openQuick }, icon('plus'), h('span', { class: 'label' }, 'Add or find', h('span', { class: 'sr' }, ' anything')), h('kbd', { 'aria-hidden': 'true' }, 'Ctrl K')),
      h('nav', { 'aria-label': 'Main' }, link('overview'), link('deadlines', 'wide-only'), link('todo', 'wide-only'),
        // On a phone there is room for five, so these two share a place and have a switch at the top (see planSwitch).
        h('a', { href: '#deadlines', class: 'plan narrow-only', 'aria-current': page === 'deadlines' ? 'page' : page === 'todo' && 'true' }, icon('plan'), 'Plan'),
        link('money'), link('memory'), link('decisions')),
      link('connect', 'connect')),
    main);
  paintBar(page === 'overview' ? skyAt(hourNow())['--high'] : getComputedStyle(main).getPropertyValue('--deep-1'));
  // Redrawing must not lose what is half typed, or throw keyboard and screen reader users back to the top.
  before = new Map(fields().map((el) => [el, el.value]));
  for (const [name, value] of typed) {
    const el = keyed(name);
    if (el) { el.value = value; for (const type of ['input', 'change']) el.dispatchEvent(new Event(type)); }
  }
  if (!key) return;
  (keyed(key) ?? main).focus({ preventScroll: true });
  if (caret[0] != null) keyed(key)?.setSelectionRange(...caret);
}

/** On a phone, the bar with the clock above the app takes the colour of what is right below it. */
function paintBar(colour) {
  if (!matchMedia('(max-width: 53.75em)').matches) return;
  for (const meta of document.querySelectorAll('meta[name=theme-color]')) meta.content = colour.trim();
}

function offlineNote() {
  const at = new Date(Date.parse(S.savedAt) + IST_OFFSET).toISOString(), today = new Date(Date.now() + IST_OFFSET).toISOString().slice(0, 10);
  const n = waiting().length;
  return h('div', { class: 'offline', role: 'status' }, icon('offline'), h('p', { class: 'grow' }, `No connection. Showing what was saved ${at.slice(0, 10) === today ? 'today' : 'on ' + at.slice(8, 10) + '/' + at.slice(5, 7)} at ${clock(at.slice(11, 16))}.`,
    n > 0 && ` ${plural(n, 'new thing')} will be saved when you’re back online.`), h('button', { class: 'plain', onclick: refresh }, 'Try again'));
}

// ---------- signing in ----------

const NOTICES = {
  closed: 'LIFE OS is not taking new accounts yet.',
  deleted: 'Your account was deleted.',
  'signin-failed': 'Google sign-in did not finish. Please try again.',
};

/** Starts again from nothing, so that the next person to log in on this device finds no trace of this one. */
async function signOut(notice = 'overview') {
  await forget();
  history.replaceState(null, '', '#' + notice);
  location.reload();
}

async function showLogin() {
  if (dialogOpen()) closeDialog();
  const from = location.hash.slice(1);
  if (from === 'welcome') return showWelcome();
  shown = '';
  const { google } = await call('GET', 'config').catch(() => ({ google: false }));
  const error = h('p', { class: 'error', role: 'alert' });
  const input = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const button = h('button', { class: google ? '' : 'primary' }, 'Log in');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    error.textContent = ''; button.disabled = true; button.textContent = 'Logging in…';
    try { await call('POST', 'login', { password: input.value.trim() }); await start(); } catch (err) { error.textContent = err.message; }
    button.disabled = false; button.textContent = 'Log in';
  } }, h('label', { class: 'field' }, google ? 'Owner password' : 'Password', input), error, button);
  frame(logo(), h('h1', {}, 'LIFE OS'),
    h('p', { class: 'muted' }, 'Deadlines, to-dos, spending, saved links and decisions in one private place.'),
    NOTICES[from] && h('p', { class: from !== 'deleted' && 'late', role: 'alert' }, NOTICES[from]),
    google && h('a', { class: 'button primary', href: '/auth/google' + (from === 'ask' ? '?next=ask' : '') }, 'Sign in with Google'),
    google ? h('details', {}, h('summary', {}, 'Owner login'), form) : form,
    h('p', { class: 'small' }, h('a', { href: '/privacy' }, 'Privacy policy')));
  if (!google) input.focus();
}

/** A page before signing in: one card under the sky of this hour. */
function frame(...content) {
  const sky = skyAt(hourNow());
  $app.replaceChildren(h('main', { id: 'main', class: 'login', tabindex: '-1', style: sky }, h('div', {}, content)));
  paintBar(sky['--high']);
}

function showWelcome() {
  const error = h('p', { class: 'error', role: 'alert' });
  const check = (...label) => h('label', { class: 'pick' }, h('input', { type: 'checkbox', required: true }), h('span', {}, label));
  frame(logo(), h('h1', {}, 'Create your account'),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      try { await call('POST', 'signup', { agree: true }); history.replaceState(null, '', '#overview'); await start(); } catch (err) { error.textContent = err.message; }
    } }, check('I am 18 or older'), check('I agree to how my data is used, as set out in the ', h('a', { href: '/privacy', target: '_blank' }, 'privacy policy')),
    error, h('button', { class: 'primary' }, 'Create account'), h('a', { href: '#overview', onclick: () => setTimeout(showLogin) }, 'Cancel')));
}

function showOffline(message) {
  frame(logo(), h('h1', {}, 'LIFE OS'), h('p', {}, message), h('button', { class: 'primary', onclick: start }, 'Try again'));
}

// ---------- start ----------

async function openAsk() {
  // The phone may open this page a moment before its payment arrives.
  for (let i = 0; i < 5; i++) {
    if (!(await load())) return; // still #ask, so logging in comes back here
    history.replaceState(null, '', '#overview');
    if (toLabel().length) { render(); return ask(); }
    if (i === 0) render();
    await new Promise((r) => setTimeout(r, 1500));
  }
  toast('No new payment to label.');
}

/** Android's Share menu, or the button for laptop browsers, brings something to save: put it in the save box. */
async function takeShared() {
  const p = new URLSearchParams(location.search);
  let parts = ['share_title', 'share_text', 'share_url'].map((k) => p.get(k)), files = [];
  const inbox = location.hash === '#memory' && await globalThis.caches?.open('shared'); // left here by sw.js
  if (inbox) {
    const [text, saved] = await Promise.all([inbox.match('/shared/text'), inbox.matchAll('/shared/file', { ignoreSearch: true })]);
    if (text) parts = await text.json();
    files = await Promise.all(saved.map(async (res) => new File([await res.blob()], decodeURIComponent(res.headers.get('X-Name')), { type: res.headers.get('Content-Type') })));
    await caches.delete('shared');
  }
  parts = parts.map((x) => x?.trim()).filter(Boolean);
  if (parts.length && !files.length) {
    // Apps often repeat the same thing in several fields.
    draftMemory(parts.filter((x, i) => !parts.some((y, j) => i !== j && y.includes(x) && (y !== x || j < i))).join('\n'));
  }
  if (location.search) history.replaceState(null, '', '/#memory');
  return files;
}

async function start() {
  const files = await takeShared();
  if (location.hash === '#ask') return openAsk();
  await open();
  if (S && files.length) addFiles(files);
  if (S && location.hash === '#link-taken') toast('That Google account already has its own LIFE OS account.');
}

const typing = () => fields().some((el) => (el === document.activeElement && el.type !== 'search') || (changed(el) && (el.type === 'search' || !el.dataset.key)));

connect({ render, busy: () => dialogOpen() || typing(), upToDate: () => drawn === S, signedOut: (wasOpen) => (wasOpen ? location.reload() : showLogin()), offline: showOffline });

addEventListener('hashchange', () => {
  if (!S || location.hash === '#main') return;
  if (location.hash === '#ask') return openAsk();
  document.getElementById('main')?.blur();
  // The overview always describes the current month.
  if (currentPage() === 'overview' && S.month !== S.today.slice(0, 7)) showMonth(null); else render();
  scrollTo(0, 0);
  document.getElementById('main')?.focus({ preventScroll: true });
});

addEventListener('keydown', (e) => {
  if (!S || dialogOpen() || e.key.toLowerCase() !== 'k' || !(e.ctrlKey || e.metaKey)) return;
  e.preventDefault();
  openQuick();
});

// A screenshot can be pasted anywhere, and a file dropped anywhere: both go to Memory.
const mayAdd = () => S && (!dialogOpen() || document.querySelector('dialog .anything'));
addEventListener('paste', (e) => {
  const files = [...e.clipboardData.files];
  if (!files.length || !mayAdd() || e.clipboardData.types.includes('text/plain')) return; // Word and Excel add a picture of the text that was copied
  e.preventDefault();
  addFiles(files);
});
let hovering;
for (const type of ['dragover', 'drop']) addEventListener(type, (e) => {
  if (!e.dataTransfer?.types.includes('Files') || !S) return;
  e.preventDefault(); // or the browser would leave LIFE OS to show the file
  clearTimeout(hovering);
  document.body.classList.toggle('dropping', type === 'dragover' && mayAdd());
  if (type === 'drop') { if (mayAdd()) addFiles([...e.dataTransfer.files]); } else hovering = setTimeout(() => document.body.classList.remove('dropping'), 200);
});

let checked = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (Date.now() - checked > 3600000) { checked = Date.now(); navigator.serviceWorker?.controller?.postMessage('check'); } // left open for hours
  // Setting up means going back and forth to copy things, so Connect stays exactly as it was left.
  if (S && currentPage() !== 'connect') comeBack();
});

// On Today the sun has moved on, and Memory asks for its list itself.
const comeBack = () => catchUp(['overview', 'memory'].includes(currentPage()));

addEventListener('online', () => (S?.savedAt ? comeBack() : S && sendWaiting()));

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('No offline copy or reminders:', e.message));
  navigator.serviceWorker.addEventListener('message', ({ data }) => {
    if (data === 'changed' && S) comeBack();
    else if (data === 'updated') toast('LIFE OS has a new version', () => location.reload(), 'Use it now');
    else if (data?.go === '/#ask' && S) openAsk();
    else if (data?.go) location.hash = data.go.slice(2);
  });
}

start();
