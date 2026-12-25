// The page behind "Connect Gmail" in LIFE OS. It runs as the person who opens it, with their own Gmail, settings and timers.
// It can read emails but not change, send or delete any. How to put it online: README.md in this folder.

// The LIFE OS sites it may send to, and no others.
const SITES = [__SITES__];

const WORDS = 'deadline "due date" "due on" "due by" "last date" "last day" submission submit registration register apply closes closing "on or before" "latest by" expires';
const CUE = /deadline|\bdue\b|last da(te|y)|submi(t|ssion)|regist(er|ration)|\bapply\b|clos(es?|ing)|on or before|no later than|latest by|expires?/i;
const PAID = /\b(paid|sent|received|debited|credited|spent|transferred|added|refund(ed)?|payment)\b/i;
const allowed = (site) => SITES.some((s) => (s instanceof RegExp ? s.test(site) : s === site));

function doGet(e) {
  const page = HtmlService.createTemplateFromFile('Page'), { code = '', site = '' } = e.parameter;
  page.code = /^[\w-]{20,400}\.[\w-]{43}$/.test(code) && allowed(site) ? code : '';
  page.site = allowed(site) ? site : '';
  page.connected = !!PropertiesService.getUserProperties().getProperty('token');
  page.email = Gmail.Users.getProfile('me').emailAddress;
  return page.evaluate().setTitle('Connect Gmail to LIFE OS').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** The page calls this when "Connect" is pressed. */
function connect(code, site, wantPayments, wantDeadlines) {
  if (!allowed(site)) throw new Error('Open this page from LIFE OS.');
  if (!wantPayments && !wantDeadlines) throw new Error('Choose at least one.');
  const answer = UrlFetchApp.fetch(site + '/ingest/gmail/connect', { method: 'post', contentType: 'application/json', payload: JSON.stringify({ code }), muteHttpExceptions: true });
  if (answer.getResponseCode() !== 200) throw new Error('This link is too old. Go back to LIFE OS and press Connect Gmail again.');
  disconnect();
  PropertiesService.getUserProperties().setProperties({ token: JSON.parse(answer.getContentText()).token, site });
  if (wantPayments) { ScriptApp.newTrigger('payments').timeBased().everyMinutes(5).create(); payments(); }
  if (wantDeadlines) { ScriptApp.newTrigger('deadlines').timeBased().everyHours(1).create(); scan(14); }
}

function disconnect() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  PropertiesService.getUserProperties().deleteAllProperties();
}

function payments() {
  const store = PropertiesService.getUserProperties(), started = Date.now();
  // From an hour before the last check, because an email can turn up late. Those already sent are remembered.
  const since = Number(store.getProperty('checked') || started) - 36e5;
  const sent = JSON.parse(store.getProperty('sent') || '[]');
  const found = [];
  list('from:famapp.in newer_than:2d', 50).filter((id) => !sent.includes(id)).forEach((id) => {
    const m = read(id);
    if (m.at < since || !/@([\w-]+\.)*famapp\.in>?\s*$/i.test(m.from)) return;
    const text = receipt(m);
    if (text) found.push({ id, date: new Date(m.at).toISOString(), text });
  });
  found.sort((a, b) => (a.date < b.date ? -1 : 1));
  if (send('payments', found)) store.setProperties({ checked: String(started), sent: JSON.stringify(sent.concat(found.map((p) => p.id)).slice(-200)) });
}

function deadlines() { scan(2); }

function scan(days) {
  const store = PropertiesService.getUserProperties(), seen = JSON.parse(store.getProperty('seen') || '[]');
  const fresh = list('newer_than:' + days + 'd -in:sent -category:promotions {' + WORDS + '}', 100).filter((id) => !seen.includes(id));
  const messages = fresh.map(read).map((m) => {
    const lines = m.text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const keep = lines.filter((l, i) => CUE.test(l) || (i > 0 && CUE.test(lines[i - 1])));
    return (keep.length || CUE.test(m.subject)) && { id: m.id, subject: m.subject, from: m.from, date: new Date(m.at).toISOString(),
      text: keep.join('\n').slice(0, 5000), link: 'https://mail.google.com/mail/#all/' + m.thread };
  }).filter(Boolean);
  if (send('messages', messages)) store.setProperty('seen', JSON.stringify(fresh.concat(seen).slice(0, 300)));
}

/** Returns whether it all arrived. When LIFE OS no longer accepts the token, this stops by itself. */
function send(name, items) {
  const store = PropertiesService.getUserProperties(), site = store.getProperty('site'), token = store.getProperty('token');
  if (!token) return false;
  for (let i = 0; i < items.length; i += 20) {
    const code = UrlFetchApp.fetch(site + '/ingest/gmail', {
      method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + token },
      payload: JSON.stringify({ [name]: items.slice(i, i + 20) }), muteHttpExceptions: true,
    }).getResponseCode();
    if (code === 401) { disconnect(); return false; }
    if (code !== 200) return false; // tried again next time
  }
  return true;
}

/** The sentences that say what was paid, without the balance. */
function receipt(m) {
  const body = m.text
    // Pictures, links, bold marks and invisible characters.
    .replace(/\r|\*|\[image:[^\]]*\]|<https?:[^>]*>|[\u00ad\u034f\u200b-\u200f\u2060\ufeff]/gi, '')
    // A sentence can be cut over several lines: "You have successfully paid", "₹60", "to Campus Cafe".
    .replace(/(.{60,})\n(?=\S)/g, '$1 ')
    .replace(/\s*\n\s*(?=₹|(rs|inr|to|from)\b)/gi, ' ')
    .replace(/(₹|\b(to|from))\s*\n\s*/gi, '$1 ');
  return [m.subject].concat(body.split(/\n+|(?<=\w{3}[.!?])\s+/))
    .map((s) => s.replace(/\s+/g, ' ').trim().replace(/^(hey|hi|hello|dear)\b[^,]*,\s*/i, '')
      .replace(/[,;]?\s*(and )?(your )?((updated|available|current|remaining|new) )*balance\b.*$/i, ''))
    .filter((s) => /₹|\brs\b|\binr\b/i.test(s) && PAID.test(s))
    .slice(0, 2).join('\n').slice(0, 500);
}

// ---------- Gmail ----------

const list = (q, maxResults) => (Gmail.Users.Messages.list('me', { q, maxResults }).messages || []).map((m) => m.id);

function read(id) {
  const m = Gmail.Users.Messages.get('me', id, { format: 'full' });
  const header = (name) => ((m.payload.headers || []).find((h) => h.name.toLowerCase() === name) || { value: '' }).value;
  const part = (p, type) => (p.mimeType === type && p.body && p.body.data ? decode(p.body.data) : (p.parts || []).reduce((found, q) => found || part(q, type), ''));
  const plain = part(m.payload, 'text/plain');
  return { id, thread: m.threadId, at: Number(m.internalDate), subject: header('subject'), from: header('from'), text: plain.trim() ? plain : words(part(m.payload, 'text/html')) };
}

// Apps Script usually hands over the bytes, and sometimes the text they were packed in.
const decode = (data) => Utilities.newBlob(typeof data === 'string' ? Utilities.base64DecodeWebSafe(data) : data).getDataAsString('UTF-8');

/** What a web page says, a line for each block. */
function words(html) {
  const named = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', ndash: '–', mdash: '—' };
  return html.replace(/<!--[\s\S]*?-->|<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/\s+/g, ' ')
    .replace(/<br\b[^>]*>|<\/(p|div|tr|td|th|li|h\d|table)\s*>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, ten, hex, name) => (name ? named[name.toLowerCase()] || all : String.fromCodePoint(Math.min(ten ? Number(ten) : parseInt(hex, 16), 0x10ffff))));
}
