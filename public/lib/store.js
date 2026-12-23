// Talks to the server and holds the latest state. Pages read S; only this file changes it.
import { toDay } from '../shared/dates.js';
import { toast } from './dom.js';

export let S = null;
let month = null; // an earlier month being shown on the Money page
let hooks = {};
export const connect = (h) => { hooks = h; };

// ---------- small things kept on this device ----------

export const kept = (key) => { try { return localStorage.getItem(key) ?? ''; } catch { return ''; } };
export const keep = (key, value) => { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* private mode */ } };
const clearSaved = () => globalThis.caches?.delete('data');

/** After signing out, nothing personal stays behind on the device. */
export function forget() {
  S = null; month = null;
  keep('draft', ''); keep('waiting', '');
  return clearSaved();
}

// ---------- requests ----------

export async function call(method, path, data) {
  let res;
  try {
    res = await fetch('/api/' + path, { method, headers: data ? { 'Content-Type': 'application/json' } : {}, body: data && JSON.stringify(data) });
  } catch { throw new Error('Could not reach LIFE OS. Check your connection.'); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || 'That did not work.'), { status: res.status });
  const savedAt = res.headers.get('X-Saved-At'); // set when this is the copy kept for having no connection
  return savedAt ? { ...out, savedAt } : out;
}

export async function load() {
  try {
    S = await call('GET', 'state' + (month ? '?month=' + month : ''));
    if (S.month === S.today.slice(0, 7)) month = null;
    if (!S.savedAt) sendWaiting();
    return true;
  } catch (e) {
    if (e.status === 401) { await clearSaved(); const wasOpen = !!S; S = null; hooks.signedOut(wasOpen); } else if (S) toast(e.message); else hooks.offline(e.message);
    return false;
  }
}

export const refresh = async () => { if (await load()) hooks.render(); };

/** What the server last answered, from the copy sw.js keeps on this device. */
export async function savedCopy(path) {
  try { return await (await (await caches.open('data')).match('/api/' + path)).json(); } catch { return null; }
}

/** Opens with what was on screen last time, and swaps in the latest as soon as it arrives. */
export async function open() {
  const saved = await savedCopy('state'), today = toDay(new Date());
  if (saved?.month !== today.slice(0, 7)) return refresh();
  S = { ...saved, today };
  hooks.render();
  await catchUp();
}

/** Shows what has changed elsewhere, but not under someone's fingers. */
export async function catchUp(always) {
  const shown = JSON.stringify(S);
  if (!(await load()) || (JSON.stringify(S) === shown && !always)) return;
  while (hooks.busy()) await new Promise((r) => setTimeout(r, 500));
  if (!hooks.upToDate()) hooks.render();
}
export const showMonth = (m) => { month = m; return refresh(); };

export async function act(method, path, data, message, undo) {
  try { await call(method, path, data); if (message) toast(message, undo); } catch (e) { toast(e.message); }
  await refresh();
}

/** Ticks something off, with a way back. */
export function tick(path, done) {
  const set = (value) => act('PATCH', path, { done: value }, value ? 'Done' : 'Back on your list', value && done ? () => set(false) : null);
  set(done);
}

// ---------- new things written without a connection ----------

export const waiting = () => JSON.parse(kept('waiting') || '[]');
export const LATER = 'No connection. Kept on this device and saved when you’re back online.';

/** Saves something new. Without a connection it waits on this device. Returns true if it had to wait. */
export async function add(list, data) {
  try { await call('POST', list, data); return false; } catch (e) {
    if (e.status) throw e; // it arrived, and the server said no
    keep('waiting', JSON.stringify([...waiting(), [list, data]]));
    return true;
  }
}

let sending = false;
export async function sendWaiting() {
  if (sending || !waiting().length) return;
  sending = true;
  let sent = 0;
  try {
    for (let next; ([next] = waiting()) && next;) {
      try { await call('POST', ...next); sent++; } catch (e) {
        if (!e.status || e.status === 401 || e.status >= 429) break; // try again later
        toast(`Could not save “${next[1].title ?? next[1].text}”: ${e.message}`);
      }
      keep('waiting', JSON.stringify(waiting().slice(1)));
    }
  } finally { sending = false; }
  if (sent) { toast(sent === 1 ? 'Saved what you wrote offline' : `Saved ${sent} things you wrote offline`); await refresh(); }
}
