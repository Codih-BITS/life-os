import { copyButton, h, toast } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { lookPicker } from '../lib/look.js';
import { hero, tile } from '../lib/tiles.js';
import { canInstall, canRemind, install, thisDevice, turnOff, turnOn } from '../lib/device.js';
import { moment, plural } from '../shared/format.js';
import { act, call, load, refresh, S, waiting } from '../lib/store.js';
import { pictureOf } from './reader.js';

const copyRow = (text) => h('div', { class: 'copy' }, h('code', { tabindex: '0' }, text), copyButton(() => text));

export function connectPage(signOut) {
  const remind = h('div', { class: 'stack' }), phone = h('ol', { class: 'steps' }), byHand = h('ol', { class: 'steps' }), gmail = h('div', { class: 'copy' }), account = h('div', { class: 'actions' }), college = h('div', { class: 'stack' }), share = h('div', {});
  Promise.all([call('GET', 'connections'), fetch('/gmail-script.txt').then((r) => r.text())]).then(([{ token, owner, linked, google, pushKey, remindHour, calendar, feeds }, script]) => {
    reminders(remind, pushKey, remindHour);
    phone.append(...phoneSteps(token)); byHand.append(...phoneByHand(token));
    const code = script.replace('__ORIGIN__', location.origin).replace('__TOKEN__', token);
    gmail.append(h('pre', { tabindex: '0', 'aria-label': 'Gmail script' }, code), copyButton(() => code));
    calendars(college, feeds);
    share.append(copyRow(calendar));
    account.append(...[
      google && !linked && h('a', { class: 'button', href: '/auth/google?link=1' }, 'Link my Google account'),
      h('button', { onclick: (e) => download(e.target) }, 'Download my data'),
      h('button', { onclick: (e) => putBack(e.target) }, 'Put a copy back'),
      h('button', { onclick: () => { if (confirm('Your phone, Gmail script and calendar link will stop working until you give them the new token or link. Continue?')) act('POST', 'token', null, 'Token replaced'); } }, 'Replace my token'),
      h('button', { onclick: () => logOut(signOut) }, 'Log out'),
      !owner && h('button', { class: 'danger', onclick: () => deleteAccount(signOut) }, 'Delete my account')].filter(Boolean));
  }).catch((e) => toast(e.message));
  const last = S.lastCapture && new Date(S.lastCapture).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const say = (text) => h('p', { class: 'muted' }, text);
  return [
    hero('quiet', h('h1', {}, 'Connect'), h('p', { class: 'over' }, 'Let LIFE OS fill itself in, from your phone, your college site and your email.')),
    h('div', { class: 'cols' }, h('div', { class: 'stack wide' },
    tile('choice', 'bell', 'Reminders', null, remind),
    tile('money', 'phone', 'FamPay payments', null,
      say(last ? `Last message from your phone: ${last}` : 'Nothing received from your phone yet. Setting it up takes about 5 minutes on Android.'),
      h('details', {}, h('summary', {}, 'Set up your phone'), phone,
        h('details', {}, h('summary', {}, 'Import didn’t work? Make the macro by hand'), byHand))),
    tile('quiet last-on-phone', 'look', 'Light or dark', null, lookPicker(), h('p', { class: 'small muted' }, 'This changes how LIFE OS looks on this device only. Automatic follows the device’s own setting.')),
    tile('quiet last-on-phone', 'person', 'Your account', null, account, h('p', { class: 'small' }, h('a', { href: '/privacy' }, 'Privacy policy')))),
    h('div', { class: 'stack wide' },
    tile('plan', 'college', 'Deadlines from your college site', null,
      say('Moodle, Canvas and most course sites give out a calendar link. Paste it here and their deadlines line up with yours, kept up to date.'), college),
    tile('plan', 'mail', 'Deadlines from Gmail', null,
      h('p', { class: 'muted' }, 'A small script in your own Google account looks for deadlines every hour. You approve each one before it is added.'),
      h('details', {}, h('summary', {}, 'Set up Gmail'), h('ol', { class: 'steps' },
        h('li', {}, 'Open ', h('a', { href: 'https://script.google.com/home/projects/create', target: '_blank', rel: 'noopener' }, 'a new Apps Script project'), ' in the Google account that gets your deadline emails.'),
        h('li', {}, 'Replace what is there with this script and save. It contains your private token, so don’t share it.', gmail),
        h('li', {}, 'Choose the function “start”, press Run, and approve access.')))),
    tile('plan', 'calendar', 'See your deadlines in Google Calendar', null,
      say('In Google Calendar on a computer, choose Other calendars, +, From URL, and paste this link. Google checks it a few times a day. Anyone with the link can see your deadlines.'), share),
    h('div', { class: 'wide-only' }, tile('mind', 'laptop', 'Save from your laptop’s browser', null,
      say('Drag this button to your bookmarks bar. On any page, click it to save that page here, along with any text you’ve selected.'),
      h('div', {}, h('a', { class: 'button', href: saver(), onclick: (e) => { e.preventDefault(); toast('Drag this to your bookmarks bar'); } }, icon('memory'), 'Save to LIFE OS'))))))];
}

/** Everything in one file, or a zip if there are pictures. The words of long documents are fetched bit by bit and put with what they belong to. */
async function download(button) {
  button.disabled = true;
  try {
    const data = await call('GET', 'export');
    for (const m of data.memories.filter((x) => x.unit)) {
      m.parts = [];
      for (let next = { more: true }; next.more;) { next = await call('GET', `parts/${m.id}?from=${m.parts.length}`); m.parts.push(...next.parts); }
    }
    const pictures = data.memories.filter((m) => m.picture), files = [];
    for (const [i, m] of pictures.entries()) {
      button.textContent = `Getting picture ${i + 1} of ${pictures.length}…`;
      const res = await fetch(pictureOf(m));
      if (!res.ok) throw new Error('A picture could not be loaded. Try again in a minute.');
      m.file = `pictures/${m.id} ${m.title.replace(/[\\/:*?"<>|\s]+/g, ' ').slice(0, 60).trim()}.${res.headers.get('Content-Type') === 'image/jpeg' ? 'jpg' : 'webp'}`;
      files.push([m.file, new Uint8Array(await res.arrayBuffer())]);
    }
    const text = JSON.stringify(data, null, 1);
    const [all, name] = files.length ? [(await import('../lib/zip.js')).zipOf([['life-os-data.json', new TextEncoder().encode(text)], ...files]), 'life-os-data.zip'] : [new Blob([text], { type: 'application/json' }), 'life-os-data.json'];
    h('a', { href: URL.createObjectURL(all), download: name }).click();
  } catch (e) { toast(e.message); }
  button.disabled = false; button.textContent = 'Download my data';
}
/** What a copy holds that can be put back so far, and what one of each is called. */
const KINDS = [['todos', 'to-do'], ['deadlines', 'deadline'], ['transactions', 'payment'], ['decisions', 'decision']];

/** Reads a copy made by "Download my data": life-os-data.json, or the zip with it inside. */
async function readCopy(file) {
  let text = '';
  if (/\.zip$/i.test(file.name)) {
    const { unzip } = await import('../lib/files.js');
    const entry = (await unzip(file)).find((e) => e.name === 'life-os-data.json');
    if (!entry) throw new Error('This zip is not a copy from LIFE OS.');
    text = await entry.text();
  } else text = await file.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This file is damaged, or is not a copy from LIFE OS. Nothing was changed.'); }
  if (!data?.exported_at || KINDS.some(([table]) => !Array.isArray(data[table]))) throw new Error('This file is not a copy from LIFE OS. Nothing was changed.');
  return data;
}

/** Puts back a downloaded copy. It shows what is new and asks first, and only ever adds. */
function putBack(button) {
  const input = h('input', { type: 'file', accept: '.json,.zip' });
  input.onchange = async () => {
    if (!input.files[0]) return;
    button.disabled = true; button.textContent = 'Reading the copy…';
    try {
      const data = await readCopy(input.files[0]);
      // Small batches, because each request may only compute for 10 ms.
      const send = async (table, check) => {
        let n = 0;
        for (let i = 0; i < data[table].length; i += 100) {
          const r = await call('POST', 'restore', { table, rows: data[table].slice(i, i + 100), check });
          n += check ? r.new : r.added;
          if (check && n > r.room) throw new Error('There is not enough room for this copy. Nothing was changed.');
        }
        return n;
      };
      // The check reads everything before anything is added, so a damaged file changes nothing.
      const counts = [];
      for (const [table, word] of KINDS) counts.push({ table, word, all: data[table].length, fresh: await send(table, true) });
      const total = counts.reduce((n, c) => n + c.fresh, 0);
      const later = data.memories?.length ? `\n\n${plural(data.memories.length, 'saved thing')} in Memory can't be put back yet.` : '';
      if (!total) toast('Everything in this copy is already here.');
      else if (confirm(`This copy has:\n${counts.filter((c) => c.all).map((c) => `${plural(c.all, c.word)}, ${c.fresh} new`).join('\n')}${later}\n\nAdd the ${plural(total, 'new thing')}? Nothing that is already here changes.`)) {
        button.textContent = 'Adding…';
        let added = 0;
               for (const { table, fresh } of counts) if (fresh) added += await send(table, false);
        await refresh();
        toast(`Added ${plural(added, 'thing')}`);
      }
    } catch (e) { toast(e.message); }
    button.disabled = false; button.textContent = 'Put a copy back';
  };
  input.click();
}


const saver = () => `javascript:void open('${location.origin}/?share_title='+encodeURIComponent(document.title)+'&share_text='+encodeURIComponent(String(getSelection()).slice(0,2000))+'&share_url='+encodeURIComponent(location.href))`;

const phoneSteps = (token) => [
  h('li', {}, 'Install MacroDroid from the Play Store and open it once.'),
  h('li', {}, 'Download this macro. It contains your private token, so don’t share it.', h('div', { class: 'actions' }, h('button', { onclick: () => downloadMacro(token) }, 'Download macro'))),
  h('li', {}, 'Open the downloaded file with MacroDroid and save the macro. If your phone doesn’t offer MacroDroid, open Export/Import inside MacroDroid and choose the file there.'),
  h('li', {}, 'Make sure the macro is switched on. Allow MacroDroid notification access, and turn off battery optimisation for it.'),
  h('li', {}, 'Allow MacroDroid to display over other apps. Then LIFE OS opens after a payment and asks what it was for. If you’d rather get a notification, turn on reminders above and delete the Open Website action from the macro.'),
];

const downloadMacro = async (token) => {
  try {
    const { famPayMacro } = await import('../shared/macro.js');
    // Not as JSON, or Chrome on Android may add .json to the name
    h('a', { href: URL.createObjectURL(new Blob([famPayMacro(location.origin, token)], { type: 'application/octet-stream' })), download: 'FamPay-to-LIFE-OS.macro' }).click();
    toast('Macro downloaded');
  } catch { toast('The macro could not be downloaded. Check your connection.'); }
};

/** For when the ready-made macro cannot be imported. */
const phoneByHand = (token) => [
  h('li', {}, 'In MacroDroid, create a new macro.'),
  h('li', {}, 'Trigger: Notification, then Notification Received. Choose “Select applications” and tick only FamApp.'),
  h('li', {}, 'Action: HTTP Request. Method POST, content type text/plain. URL:', copyRow(location.origin + '/ingest/payment')),
  h('li', {}, 'Add a header named Authorization with this value:', copyRow('Bearer ' + token)),
  h('li', {}, 'In the request body, use the “…” button to insert the notification title, then a new line, then the notification text.'),
  h('li', {}, 'Add a second action: Open Website, with this address.', copyRow(location.origin + '/#ask')),
  h('li', {}, 'Save it, and go on with the last steps above.'),
];

/** Calendar links already added, and a box for another. */
function calendars(box, feeds) {
  const redraw = async () => calendars(box, (await call('GET', 'connections')).feeds);
  const run = async (e, fn) => { e.target.disabled = true; try { await fn(); await load(); } catch (err) { toast(err.message); } await redraw().catch(() => {}); };
  const found = (n) => (n ? `${plural(n, 'deadline')} found` : 'Connected. Nothing is due in it yet.');
  const input = h('input', { type: 'url', required: true, maxlength: 1000, placeholder: 'https://', 'aria-label': 'Calendar link' });
  const error = h('p', { class: 'error', role: 'alert' });
  const button = h('button', { class: feeds.length ? '' : 'primary' }, 'Add');
  box.replaceChildren(...[
    feeds.length > 0 && h('ul', { class: 'list' }, feeds.map((f) => h('li', { class: 'wrap' }, h('div', { class: 'grow' }, h('p', {}, f.name),
      h('p', { class: f.problem ? 'small late' : 'small muted' }, f.problem || (f.checked_at ? `Checked ${moment(f.checked_at)}` : 'Not checked yet'))),
    h('div', { class: 'actions' }, h('button', { 'aria-label': `Check now: ${f.name}`, onclick: (e) => run(e, async () => toast(found((await call('POST', 'feeds/' + f.id)).found))) }, 'Check now'),
      h('button', { class: 'plain', 'aria-label': `Remove ${f.name}`, onclick: (e) => { if (confirm('Remove this calendar and its unfinished deadlines?')) run(e, () => call('DELETE', 'feeds/' + f.id)); } }, 'Remove'))))),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = ''; button.disabled = true; button.textContent = 'Reading…';
      try { toast(found((await call('POST', 'feeds', { url: input.value })).found)); await load(); await redraw(); } catch (err) { error.textContent = err.message; button.disabled = false; button.textContent = 'Add'; }
    } }, h('div', { class: 'quick' }, input, button), error),
    h('details', {}, h('summary', {}, 'Where to find the link'), h('ul', { class: 'bullets' },
      h('li', {}, 'Moodle: open Calendar, then “Import or export calendars” and “Export calendar”. Choose all events for the longest time on offer, and press “Get calendar URL”.'),
      h('li', {}, 'Canvas: open Calendar, and press “Calendar feed” on the right.'),
      h('li', {}, 'Others: look for “iCal”, “subscribe” or a link ending in .ics.')))].filter(Boolean));
}

const HOURS = Array.from({ length: 18 }, (_, i) => i + 5);
const hourName = (n) => `${n % 12 || 12} ${n < 12 ? 'am' : 'pm'}`;

async function reminders(box, pushKey, hour) {
  const draw = () => reminders(box, pushKey, hour);
  const button = (label, fn, props = {}) => h('button', { ...props, onclick: async (e) => { e.target.disabled = true; try { await fn(); } catch (err) { toast(err.message); } draw(); } }, label);
  const say = (text) => h('p', { class: 'muted' }, text);
  const get = canInstall() && button('Put LIFE OS on this device', install);
  if (!pushKey) return box.replaceChildren(say('Reminders are not set up on this server yet.'));
  if (!canRemind) {
    return box.replaceChildren(say(/iphone|ipad/i.test(navigator.userAgent) ? 'On iPhone, first add LIFE OS to your home screen: tap Share, then “Add to Home Screen”. Open it from there and come back to this page.'
      : 'This browser does not support reminders. Try Chrome on your phone.'));
  }
  if (!(await thisDevice())) {
    return box.replaceChildren(say('Get a morning summary when something is due, a nudge 2 hours before timed deadlines, and “What was it for?” right after a payment.'),
      h('div', { class: 'actions' }, ...[button('Turn on reminders', async () => { await turnOn(pushKey); hour ??= 8; toast('Reminders are on'); }, { class: 'primary' }), get].filter(Boolean)));
  }
  const pick = h('select', { id: 'remind-hour', onchange: async () => {
    const next = pick.value === '' ? null : Number(pick.value);
    try { await call('POST', 'reminders/hour', { hour: next }); hour = next; toast('Saved'); } catch (e) { toast(e.message); draw(); }
  } }, h('option', { value: '' }, 'Off'), HOURS.map((n) => h('option', { value: n }, hourName(n))));
  pick.value = hour ?? '';
  const send = async () => { await call('POST', 'reminders/test', { endpoint: (await thisDevice()).endpoint }); toast('Sent. It should arrive in a few seconds.'); };
  box.replaceChildren(say('On for this device.'),
    h('div', { class: 'inline' }, h('label', { for: 'remind-hour' }, 'Daily summary at'), pick),
    h('div', { class: 'actions' }, ...[button('Send a test', send), button('Turn off here', turnOff), get].filter(Boolean)));
}

/** Reminders stop on this device too, so the next person to use it does not get them. */
async function logOut(signOut) {
  const unsaved = waiting().length;
  if (unsaved && !confirm(`${plural(unsaved, 'new thing')} written offline will be lost. Log out anyway?`)) return;
  await turnOff().catch(() => {});
  try { await call('POST', 'logout'); await signOut(); } catch (e) { toast(e.message); }
}

async function deleteAccount(signOut) {
  if (!confirm('Delete your account and everything in it? This cannot be undone.')) return;
  await turnOff().catch(() => {});
  try { await call('DELETE', 'account'); await signOut('deleted'); } catch (e) { toast(e.message); }
}
