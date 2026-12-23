// Runs in the background: opens the app without waiting for the network, shows reminders, and receives shared files.
// The app's own files come from the copy on this device, which is compared with the site after every start.
// Your data is always fetched fresh when there is a connection. Its saved copy is only for the moment before it arrives.
const SHELL = 'shell', DATA = 'data', SHARED = 'shared';
const PATIENCE = 6000; // on a connection this slow, show the saved copy
const DEVELOPING = location.host === 'localhost:8787'; // `npm run dev` always shows the files as they are now
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

self.addEventListener('install', (event) => { self.skipWaiting(); event.waitUntil(updateShell()); });
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('message', (event) => { if (event.data === 'check') event.waitUntil(lookForUpdate()); });

/** Gets the page and every file it names. If any differs from the saved copy, all are replaced together. Returns true if so. */
async function updateShell() {
  const page = await fetch('/', { cache: 'no-cache' });
  const names = [...(await page.clone().text()).matchAll(/(?:href|src)="(\/[^"?#]+\.\w+)"/g)].map((m) => m[1]);
  const files = await Promise.all([['/', page], ...[...new Set(names)].map(async (name) => [name, await fetch(name, { cache: 'no-cache' })])]);
  if (!names.includes('/app.js') || files.some(([, res]) => !res.ok)) throw new Error('The site could not be read completely');
  const cache = await caches.open(SHELL);
  const same = await Promise.all(files.map(async ([name, res]) => (await (await cache.match(name))?.text()) === await res.clone().text()));
  if (same.every(Boolean)) return false;
  await Promise.all(files.map(([name, res]) => cache.put(name, res)));
  return true;
}

const lookForUpdate = () => updateShell().then((changed) => changed && tell('updated')).catch(() => { /* no connection: next time */ });

self.addEventListener('fetch', (event) => {
  const { request } = event, url = new URL(request.url), path = url.pathname;
  if (url.origin !== location.origin) return;
  if (path === '/share' && request.method === 'POST') return event.respondWith(takeShared(request));
  if (request.method !== 'GET' || /^\/(?:auth|vendor|ingest)\//.test(path)) return;
  if (path.startsWith('/api/')) {
    // The overview and the unsearched Memory list. Nothing else is kept on the device.
    if (path + url.search === '/api/state' || path + url.search === '/api/memories?q=&kind=&tag=') event.respondWith(freshest(event, DATA, path));
    return;
  }
  const start = request.mode === 'navigate' && !/\.\w+$|^\/privacy/.test(path);
  // Compared a little later, so that one start never mixes files of two versions.
  if (start) event.waitUntil(pause(5000).then(lookForUpdate));
  const saved = () => caches.open(SHELL).then((cache) => cache.match(start ? '/' : path));
  event.respondWith(DEVELOPING ? fetch(request).catch(saved) : saved().then((res) => res ?? fetch(request)));
});

async function freshest(event, name, key) {
  const cache = await caches.open(name);
  const network = fetch(event.request);
  event.waitUntil(network.then(async (res) => {
    if (!res.ok) return;
    const copy = res.clone(), headers = new Headers(copy.headers);
    headers.set('X-Saved-At', new Date().toISOString());
    await cache.put(key, new Response(copy.body, { headers }));
  }).catch(() => {}));
  try {
    return await Promise.race([network, pause(PATIENCE).then(() => { throw new Error('slow'); })]);
  } catch {
    return (await cache.match(key)) ?? network;
  }
}

/** Something shared from another app. It waits here until the page has opened and asks for it. */
async function takeShared(request) {
  const form = await request.formData();
  const cache = await caches.open(SHARED);
  await cache.put('/shared/text', Response.json(['title', 'text', 'url'].map((k) => form.get(k)).filter((v) => typeof v === 'string' && v.trim())));
  const files = form.getAll('file').filter((f) => f instanceof File && f.size);
  await Promise.all(files.map((file, i) => cache.put(`/shared/file?${i}`, new Response(file, { headers: { 'X-Name': encodeURIComponent(file.name) } }))));
  return Response.redirect('/#memory', 303);
}

// ---------- reminders ----------

self.addEventListener('push', (event) => {
  let m;
  try { m = event.data.json(); } catch { m = { title: 'LIFE OS', body: 'Something is waiting for you.', tag: 'today', url: '/#overview' }; }
  event.waitUntil(self.registration.showNotification(m.title, {
    body: m.body, tag: m.tag, renotify: m.tag === 'today', actions: m.actions ?? [], data: m.url, icon: '/icon-192.png', badge: '/badge.png',
  }));
});

const ACTIONS = {
  done: (id) => ['deadlines', id, { done: true }],
  label: (id, category) => ['transactions', id, { label: category }],
};

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const [name, ...rest] = event.action.split('/');
  const action = ACTIONS[name]?.(...rest);
  event.waitUntil((async () => {
    if (action) {
      const [list, id, change] = action;
      const res = await fetch(`/api/${list}/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change) }).catch(() => null);
      if (res?.ok) return tell('changed');
    }
    // No button, or it did not work: open the right page.
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (!open) return self.clients.openWindow(event.notification.data);
    await open.focus();
    open.postMessage({ go: event.notification.data });
  })());
});

const tell = async (message) => { for (const page of await self.clients.matchAll({ type: 'window' })) page.postMessage(message); };

self.addEventListener('pushsubscriptionchange', (event) => event.waitUntil((async () => {
  const subscription = event.newSubscription ?? await self.registration.pushManager.subscribe(event.oldSubscription.options);
  await fetch('/api/reminders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription }) });
})()));
