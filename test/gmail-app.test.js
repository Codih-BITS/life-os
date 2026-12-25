import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parsePayment } from '../src/parse.js';

const SITE = 'https://example.com', CODE = 'a'.repeat(30) + '.' + 'b'.repeat(43);
/** The page as it runs in Google, with a mailbox made of these emails. */
function google(emails) {
  let store = {}; const triggers = [], posts = [], world = { status: 200 }, reads = [];
  const properties = { getProperty: (k) => store[k] ?? null, setProperty: (k, v) => { store[k] = v; }, setProperties: (o) => Object.assign(store, o), deleteAllProperties: () => { store = {}; } };
  const trigger = (name) => { const t = { name }, set = (n) => { t.every = n; return t; }; return Object.assign(t, { timeBased: () => t, everyMinutes: set, everyHours: set, create: () => triggers.push(t) }); };
  const data = (s) => (world.packed ? Buffer.from(s).toString('base64url') : [...Buffer.from(s)]);
  const context = vm.createContext({ console,
    ScriptApp: { getProjectTriggers: () => [...triggers], deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1), newTrigger: trigger },
    PropertiesService: { getUserProperties: () => properties },
    Utilities: { base64DecodeWebSafe: (s) => [...Buffer.from(s, 'base64url')], newBlob: (b) => ({ getDataAsString: () => Buffer.from(b).toString('utf8') }) },
    HtmlService: { createTemplateFromFile: () => { const page = { evaluate: () => ({ setTitle: () => ({ addMetaTag: () => page }) }) }; return page; } },
    Gmail: { Users: { getProfile: () => ({ emailAddress: 'someone@example.com' }), Messages: {
      list: (_, { q }) => ({ messages: emails.filter((e) => q.startsWith('from:famapp.in') === !e.deadline).map(({ id }) => ({ id })) }),
      get: (_, id) => { reads.push(id); const e = emails.find((x) => x.id === id), body = (type, s) => ({ mimeType: type, body: { data: data(s) } });
        return { threadId: 't' + id, internalDate: String(Date.now() - e.ago * 60000), payload: { mimeType: 'multipart/mixed', headers: [{ name: 'Subject', value: e.subject }, { name: 'From', value: e.from ?? 'FamApp <no-reply@famapp.in>' }],
          parts: [{ mimeType: 'multipart/alternative', parts: [e.body && body('text/plain', e.body), e.html && body('text/html', e.html)].filter(Boolean) }] } }; } } } },
    UrlFetchApp: { fetch: (url, o) => { posts.push({ url, ...o, ...JSON.parse(o.payload) }); const connecting = url.endsWith('/connect'); const code = connecting && posts.at(-1).code !== CODE ? 401 : connecting ? 200 : world.status; return { getResponseCode: () => code, getContentText: () => '{"token":"7.1.abc"}' }; } } });
  vm.runInContext(readFileSync('gmail-app/Code.gs', 'utf8').replace('__SITES__', `'${SITE}', /^https:\\/\\/pr-\\d+\\.example\\.com$/`), context);
  return { call: (name, ...args) => { context.args = args; return vm.runInContext(`${name}(...args)`, context); }, triggers, posts, world, reads, sent: () => posts.flatMap((p) => p.payments ?? []), kept: () => store };
}
const HTML = { id: 'a', ago: 2, subject: 'Your payment of ₹1.00 is successful', html: '<html><head><style>p{color:red}</style></head><body><table><tr><td>Hey Some One,<br>You have successfully\n   paid</td></tr><tr><td><b>&#8377;1.00</b></td></tr><tr><td>to&nbsp;Asha &amp; Sons</td></tr><tr><td>Updated balance ₹9.99</td></tr></table></body></html>' };

test('connecting swaps the code, sets the timers and sends what was paid', () => {
  for (const packed of [false, true]) {
    const g = google([HTML]); g.world.packed = packed; g.call('connect', CODE, SITE, true, true);
    assert.deepEqual(g.triggers.map((t) => [t.name, t.every]), [['payments', 5], ['deadlines', 1]]);
    assert.equal(g.sent()[0].text, 'Your payment of ₹1.00 is successful\nYou have successfully paid ₹1.00 to Asha & Sons');
    assert.equal(parsePayment(g.sent()[0].text).payee, 'Asha & Sons');
    assert.equal(g.posts[1].headers.Authorization, 'Bearer 7.1.abc');
    g.call('payments'); assert.equal(g.sent().length, 1);
    g.call('connect', CODE, SITE, true, false); assert.deepEqual(g.triggers.map((t) => t.name), ['payments'], 'connecting again replaces the timers');
  }
});
test('only our own sites, and only with a code that works', () => {
  const g = google([HTML]);
  for (const site of ['https://evil.example', SITE + '.evil.example', 'https://pr-1.example.com.evil.example', '', undefined]) assert.throws(() => g.call('connect', CODE, site, true, true), /from LIFE OS/);
  assert.deepEqual(g.posts, []);
  assert.throws(() => g.call('connect', 'old', SITE, true, true), /too old/);
  assert.throws(() => g.call('connect', CODE, SITE, false, false), /at least one/);
  assert.deepEqual([g.triggers.length, g.sent().length, g.kept()], [0, 0, {}]);
});
test('it stops by itself once the token is replaced, and tries again when the site is down', () => {
  const g = google([HTML]); g.world.status = 503; g.call('connect', CODE, SITE, true, false);
  g.world.status = 200; g.call('payments'); g.call('payments'); assert.equal(g.sent().length, 2, 'once when it failed, once more after');
  const h = google([HTML]); h.world.status = 401; h.call('connect', CODE, SITE, true, true);
  assert.deepEqual([h.triggers.map((t) => t.name).filter((n) => n === 'payments'), h.kept()], [[], {}]);
});
test('deadlines are read once, and other senders are not payments', () => {
  const g = google([{ id: 'd', deadline: true, ago: 60, from: 'x', subject: 'Form', body: 'Hello\nThe last date is Friday\nBye' }, { ...HTML, id: 'e', from: 'x@notfamapp.in' }]);
  g.call('connect', CODE, SITE, true, true);
  assert.deepEqual(g.sent(), []);
  const [m] = g.posts.flatMap((p) => p.messages ?? []); assert.deepEqual([m.id, m.text, m.link], ['d', 'The last date is Friday\nBye', 'https://mail.google.com/mail/#all/td']);
  g.call('deadlines'); assert.equal(g.reads.filter((id) => id === 'd').length, 1);
});
