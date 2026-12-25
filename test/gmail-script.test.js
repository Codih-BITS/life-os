import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parsePayment } from '../src/parse.js';

const MINUTE = 60000;
/** The script as it runs in Google, with a mailbox made of these emails. */
function gmail(emails, changes = (s) => s) {
  const store = {}, posts = [], triggers = [], searches = [];
  const message = (e) => ({ getId: () => e.id, getSubject: () => e.subject, getPlainBody: () => e.body, getFrom: () => e.from ?? 'FamApp <no-reply@famapp.in>', getDate: () => new Date(Date.now() - e.ago * MINUTE) });
  const trigger = (name) => { const t = { name }; const set = (k) => (n) => { t[k] = n; return t; }; Object.assign(t, { timeBased: () => t, everyMinutes: set('minutes'), everyHours: set('hours'), create: () => triggers.push(t) }); return t; };
  const world = { down: false };
  const context = vm.createContext({ console: { log() {} },
    ScriptApp: { getProjectTriggers: () => [...triggers], deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1), newTrigger: trigger },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => store[k] ?? null, setProperties: (o) => Object.assign(store, o) }) },
    GmailApp: { search: (q) => { searches.push(q); return emails.filter((e) => q.startsWith('from:famapp.in') === !e.deadline).map((e) => ({ getMessages: () => [message(e)], getLastMessageDate: () => message(e).getDate(), getPermalink: () => 'https://mail.google.com/x' })); } },
    UrlFetchApp: { fetch: (url, o) => { if (world.down) throw new Error('no answer'); posts.push({ url, ...o, ...JSON.parse(o.payload) }); } } });
  vm.runInContext(changes(readFileSync('public/gmail-script.txt', 'utf8')).replace('__ORIGIN__', 'https://example.com').replace('__TOKEN__', '7.1.abc'), context);
  return { run: (name) => vm.runInContext(`${name}()`, context), posts, triggers, searches, world, sent: () => posts.flatMap((p) => p.payments ?? []) };
}
const RECEIPT = { id: 'a', ago: 2, subject: 'You paid ₹60 to Campus Cafe', body: 'Hey Someone, You have successfully paid ₹60.00 to\nCampus Cafe at 06:29 PM IST, 27 August 2026 with transaction id FMPIB99999999. Your updated balance is ₹9.99. UTR: 999999999999.\n\nNeed help? Write to us.' };

test('a receipt is sent once, without the balance or the greeting', () => {
  const g = gmail([RECEIPT]); g.run('start');
  assert.deepEqual(g.triggers.map((t) => [t.name, t.minutes ?? t.hours]), [['payments', 5], ['sync', 1]]);
  const [p] = g.sent();
  assert.equal(p.text, 'You paid ₹60 to Campus Cafe\nYou have successfully paid ₹60.00 to Campus Cafe at 06:29 PM IST, 27 August 2026 with transaction id FMPIB99999999.');
  assert.deepEqual([g.posts[0].url, g.posts[0].headers.Authorization], ['https://example.com/ingest/gmail', 'Bearer 7.1.abc']);
  g.run('payments'); g.run('start');
  assert.equal(g.sent().length, 1); assert.equal(g.triggers.length, 2, 'running it again does not add to the timers');
});
test('a receipt laid out over several lines keeps its amount and who was paid', () => {
  const layouts = [
    'Hey Some One,\nYou have successfully paid\n\n₹1.00\nto Asha Rao',
    'Hey Some One,\r\nYou have successfully paid\r\n\r\n*₹1.00*\r\nto *Asha Rao*\r\nTransaction ID\r\nFMPIB99999999\r\nUpdated balance\r\n₹9.99\r\n',
    '[image: FamApp] <https://famapp.in/x>\n\nHey Some One,\n\nYou have successfully paid\n\n\u200c ₹1.00\n\nto\n\nAsha Rao\n\nPaid on 25 Dec\n\nYour balance is ₹9.99',
  ];
  for (const body of layouts) {
    const g = gmail([{ id: 'r', ago: 1, subject: 'Your payment of ₹1.00 is successful', body }]); g.run('payments');
    const text = g.sent()[0].text;
    assert.equal(text, 'Your payment of ₹1.00 is successful\nYou have successfully paid ₹1.00 to Asha Rao');
    const p = parsePayment(text); assert.deepEqual([p.amount, p.direction, p.payee], [100, 'out', 'Asha Rao']);
  }
  const g = gmail([{ id: 'r', ago: 1, subject: 'You received ₹5.00', body: 'Hey Some One,\nYou have successfully received\n\n₹5.00\nfrom Asha Rao' }]); g.run('payments');
  const p = parsePayment(g.sent()[0].text); assert.deepEqual([p.amount, p.direction, p.payee], [500, 'in', 'Asha Rao']);
});
test('a sentence that Gmail wrapped stays whole', () => {
  const g = gmail([{ ...RECEIPT, body: 'You have successfully paid ₹60.00 to The Old Campus Cafe And Bakery\nHouse at 06:29 PM IST, 27 August 2026. Your updated balance is ₹9.99.' }]); g.run('payments');
  assert.equal(parsePayment(g.sent()[0].text.split('\n')[1]).payee, 'The Old Campus Cafe And Bakery House');
  assert.ok(!g.sent()[0].text.includes('9.99'));
});
test('what is not a receipt stays in Gmail', () => {
  const g = gmail([{ ...RECEIPT, id: 'b', from: 'FamApp famapp.in <x@evil.example>' }, { ...RECEIPT, id: 'c', from: 'x@notfamapp.in' }, { ...RECEIPT, id: 'd', ago: 90 },
    { id: 'e', ago: 1, subject: 'New card designs', body: 'Have a look.\n\nYour balance is ₹12.' }]);
  g.run('payments'); assert.deepEqual(g.posts, []);
});
test('nothing is lost when the site cannot be reached', () => {
  const g = gmail([RECEIPT]); g.world.down = true;
  assert.throws(() => g.run('payments')); g.world.down = false; g.run('payments');
  assert.deepEqual(g.sent().map((p) => p.id), ['a']);
});
test('either half can be left out', () => {
  const mails = [RECEIPT, { id: 'z', deadline: true, ago: 60, from: 'x', subject: 'Form', body: 'The last date is Friday' }];
  const only = gmail(mails, (s) => s.replace('DEADLINES = true', 'DEADLINES = false')); only.run('start');
  assert.deepEqual([only.triggers.map((t) => t.name), only.posts.map((p) => !!p.payments)], [['payments'], [true]]);
  const other = gmail(mails, (s) => s.replace('PAYMENTS = true', 'PAYMENTS = false')); other.run('start');
  assert.deepEqual([other.triggers.map((t) => t.name), other.posts.map((p) => p.messages?.length)], [['sync'], [1]]);
});
test('the wording of receipts', () => {
  const read = (s) => { const p = parsePayment(s); return p && [p.amount, p.direction, p.payee]; };
  assert.deepEqual(read('You paid ₹60 at KL University SB using UPI. Transaction ID: FMPU01a1e331-4768. Status: Successful'), [6000, 'out', 'KL University SB']);
  assert.deepEqual(read('You have successfully paid ₹60.00 to Campus Cafe at 06:29 PM IST, 27 August 2026'), [6000, 'out', 'Campus Cafe']);
  assert.deepEqual(read('Your payment of ₹1,250 to Campus Cafe is successful'), [125000, 'out', 'Campus Cafe']);
  assert.deepEqual(read('You received ₹1.07 in your FamX account\nYou have successfully received ₹1.07 from Asha at 06:29 PM IST. Purpose: Paid via CRED'), [107, 'in', 'Asha']);
  assert.equal(read('Your payment of ₹60 to Campus Cafe has failed'), null);
});
