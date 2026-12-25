// Runs LIFE OS locally with a stand-in for a browser's push service, and reads what it would have shown on the phone.
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { calendar } from './samples.mjs';
import { sandbox } from './server.mjs';

const P = 9694, server = sandbox(8794), U = server.url;
const phone = createECDH('prime256v1'); phone.generateKeys();
const auth = randomBytes(16);
const keys = { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') };
let inbox = [], answer = 201, college = null; // the college site's calendar, or null when it is down

/** Opens a message the way a browser does. */
function decrypt(data) {
  const salt = data.subarray(0, 16), sender = data.subarray(21, 86), sealed = data.subarray(86, -16);
  const secret = hkdfSync('sha256', phone.computeSecret(sender), auth, Buffer.concat([Buffer.from('WebPush: info\0'), phone.getPublicKey(), sender]), 32);
  const part = (info, n) => Buffer.from(hkdfSync('sha256', Buffer.from(secret), salt, Buffer.from(info + '\0'), n));
  const d = createDecipheriv('aes-128-gcm', part('Content-Encoding: aes128gcm', 16), part('Content-Encoding: nonce', 12));
  d.setAuthTag(data.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(sealed), d.final()]).subarray(0, -1).toString());
}
const service = createServer(async (req, res) => {
  if (req.method === 'GET') return college ? res.end(calendar(college)) : res.writeHead(500).end();
  const parts = []; for await (const c of req) parts.push(c);
  const jwt = /^vapid t=([\w-]+)\.([\w-]+)\.[\w-]{86}, k=[\w-]{87}$/.exec(req.headers.authorization);
  inbox.push({ to: req.url, ttl: Number(req.headers.ttl), claims: JSON.parse(Buffer.from(jwt[2], 'base64url')), ...decrypt(Buffer.concat(parts)) });
  res.writeHead(answer).end();
}).listen(P);
/** What arrived since the last look, after giving it a moment. */
async function arrived(n) {
  for (let i = 0; i < 40 && inbox.length < n; i++) await new Promise((r) => setTimeout(r, 50));
  if (!n) await new Promise((r) => setTimeout(r, 400));
  const got = inbox; inbox = [];
  assert.equal(got.length, n, JSON.stringify(got));
  return got;
}
const HOUR = 3600e3, IST = 330 * 60000;
const local = (ms) => new Date(ms + IST).toISOString();
const clockTick = async (ms) => assert.equal((await fetch(`${U}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*&time=${ms}`)).status, 200);

try {
  await server.start({ TEST_PUSH_HOST: `localhost:${P}` });
  const login = await fetch(U + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"password":"dev-password"}' });
  const headers = { 'Content-Type': 'application/json', Cookie: login.headers.get('set-cookie').split(';')[0] };
  const api = async (method, path, data) => { const r = await fetch(`${U}/api/${path}`, { method, headers, body: data && JSON.stringify(data) }); return { status: r.status, ...(await r.json()) }; };
  const pay = (text) => fetch(U + '/ingest/payment', { method: 'POST', headers: { Authorization: 'Bearer dev-ingest-token' }, body: text }).then((r) => r.json());
  const on = (path) => ({ endpoint: `http://localhost:${P}/${path}`, keys });

  // turning reminders on
  assert.match((await api('GET', 'connections')).pushKey, /^B[\w-]{86}$/);
  assert.equal((await api('GET', 'state')).reminders, false);
  for (const endpoint of ['https://evil.example/x', 'http://169.254.169.254/latest', 'http://localhost:1/x']) assert.equal((await api('POST', 'reminders', { subscription: { endpoint, keys } })).status, 400, endpoint);
  assert.equal((await api('POST', 'reminders', { subscription: { ...on('a'), keys: { p256dh: 'x', auth: 'y' } } })).status, 400);
  assert.equal((await api('POST', 'reminders/test', { endpoint: on('a').endpoint })).status, 400, 'not registered yet');
  for (let i = 0; i < 2; i++) assert.equal((await api('POST', 'reminders', { subscription: on('a'), first: true })).status, 200, 'twice is the same as once');
  assert.equal((await api('GET', 'connections')).remindHour, 8);
  assert.equal((await api('GET', 'state')).reminders, true);
  assert.equal((await api('POST', 'reminders/test', { endpoint: on('a').endpoint })).status, 200);
  const [hello] = await arrived(1);
  assert.equal(hello.title, 'Reminders are on');
  assert.deepEqual([hello.claims.aud, hello.claims.sub], [`http://localhost:${P}`, U]);

  // a payment asks what it was for
  await pay('You paid ₹120 to Ramesh Stores');
  let [q] = await arrived(1);
  assert.deepEqual([q.title, q.body, q.url, q.actions.map((a) => a.title)], ['What was ₹120 for?', 'Paid to Ramesh Stores', '/#ask', ['Food', 'Groceries']]);
  const [, id] = q.actions[1].action.split('/');
  assert.equal((await api('PATCH', 'transactions/' + id, { label: 'Rent' })).status, 400);
  assert.equal((await api('PATCH', 'transactions/' + id, { label: 'Groceries' })).status, 200);
  await pay('You paid ₹80.50 to Ramesh Stores');
  [q] = await arrived(1);
  assert.deepEqual([q.title, q.actions.map((a) => a.title)], ['What was ₹80.50 for?', ['Groceries', 'Food']], 'the usual answer comes first');
  assert.equal((await pay('What was ₹80.50 for?\nPaid to Ramesh Stores')).status, 'ignored', 'its own question is never read as a payment');
  await pay('Asha paid you ₹300'); await pay('See you at 5?');
  await arrived(0);

  // a timed deadline
  const now = Math.floor(Date.now() / HOUR) * HOUR + 30 * 60000; // a full hour in India
  const due = local(now + 26 * HOUR), at = { title: 'OS quiz', due_day: due.slice(0, 10), due_time: due.slice(11, 16) };
  await api('POST', 'deadlines', at);
  await api('POST', 'reminders/hour', { hour: null });
  await clockTick(now + 23 * HOUR); await arrived(0);
  await clockTick(now + 24.2 * HOUR);
  const [soon] = await arrived(1);
  assert.match(soon.title, /^OS quiz at \d/); assert.equal(soon.body, 'Due in about 2 hours');
  await clockTick(now + 24.4 * HOUR); await arrived(0);
  const quiz = (await api('GET', 'state')).deadlines[0];
  await api('PATCH', 'deadlines/' + quiz.id, { ...at, notes: 'Bring ID' });
  await clockTick(now + 24.5 * HOUR); await arrived(0);
  const later = local(now + 28 * HOUR);
  await api('PATCH', 'deadlines/' + quiz.id, { ...at, due_day: later.slice(0, 10), due_time: later.slice(11, 16) });
  await clockTick(now + 27 * HOUR); await arrived(1);
  await api('PATCH', 'deadlines/' + quiz.id, { done: true });

  // the daily summary, at the chosen hour and once a day
  const morning = Date.parse(local(Date.now()).slice(0, 10) + 'T00:00:00Z') - IST + 3 * 864e5 + 7 * HOUR; // 7 am in three days
  await api('POST', 'deadlines', { title: 'Lab record', due_day: local(morning).slice(0, 10) });
  await api('POST', 'reminders/hour', { hour: 7 });
  await clockTick(morning - HOUR); await arrived(0);
  await clockTick(morning);
  const [day] = await arrived(1);
  assert.equal(day.title, '1 due today'); assert.match(day.body, /^Today: Lab record\n1 payment without a label$/);
  await clockTick(morning + 0.2 * HOUR); await arrived(0);

  // a browser that has gone away is forgotten
  answer = 410;
  assert.equal((await api('POST', 'reminders/test', { endpoint: on('a').endpoint })).status, 400);
  await arrived(1);
  assert.equal((await api('GET', 'state')).reminders, false);
  answer = 201;

  // turning reminders off
  await api('POST', 'reminders', { subscription: on('b') });
  await api('DELETE', 'reminders', { endpoint: on('b').endpoint });
  await pay('You paid ₹15 to Tea Stall'); await arrived(0);

  // a college calendar stays in step with the site
  const inDays = (n) => local(Date.now() + n * 864e5).slice(0, 10), site = `http://localhost:${P}/college.ics`;
  const titles = async () => (await api('GET', 'state')).deadlines.filter((d) => d.feed_id && !d.done_at).map((d) => `${d.title} ${d.due_day} ${d.due_time}`);
  assert.equal((await api('POST', 'feeds', { url: site })).status, 400, 'a link that does not work is refused');
  assert.equal((await api('GET', 'connections')).feeds.length, 0);
  college = [['a', 'Assignment 1', inDays(4), 'CS1'], ['b', 'Assignment 2', inDays(6), 'CS1'], ['c', 'Quiz', inDays(9), 'MATH']];
  assert.equal((await api('POST', 'feeds', { url: site })).found, 3);
  assert.equal((await api('POST', 'feeds', { url: site })).status, 400, 'once is enough');
  assert.deepEqual(await titles(), [`CS1: Assignment 1 ${inDays(4)} 23:59`, `CS1: Assignment 2 ${inDays(6)} 23:59`, `MATH: Quiz ${inDays(9)} 23:59`]);
  const [first, second] = (await api('GET', 'state')).deadlines.filter((d) => d.feed_id);
  await api('DELETE', 'deadlines/' + first.id);
  await api('PATCH', 'deadlines/' + second.id, { done: true });
  college = [['a', 'Assignment 1', inDays(4), 'CS1'], ['b', 'Assignment 2', inDays(6), 'CS1'], ['d', 'Project', inDays(12), 'CS1']];
  await clockTick(Date.now() + HOUR);
  assert.deepEqual(await titles(), [`MATH: Quiz ${inDays(9)} 23:59`], 'checked every few hours, not every run');
  await clockTick(Date.now() + 4 * HOUR);
  assert.deepEqual(await titles(), [`CS1: Project ${inDays(12)} 23:59`], 'deleted and finished ones stay that way, cancelled ones go, new ones arrive');
  college = null;
  await clockTick(Date.now() + 8 * HOUR);
  const [broken] = (await api('GET', 'connections')).feeds;
  assert.match(broken.problem, /500/); assert.equal((await titles()).length, 1, 'a site being down changes nothing');
  await api('DELETE', 'feeds/' + broken.id); assert.deepEqual(await titles(), []);
  assert.equal((await api('POST', 'feeds', { url: (await api('GET', 'connections')).calendar })).status, 400, 'its own calendar would go round in circles');

  // repeating deadlines
  await api('POST', 'deadlines', { title: 'Lab', due_day: inDays(1), repeats: 'week' });
  const labs = async () => (await api('GET', 'state')).deadlines.filter((d) => d.title === 'Lab').map((d) => [d.id, d.due_day, !!d.done_at]);
  const [[lab]] = await labs();
  for (let i = 0; i < 2; i++) await api('PATCH', 'deadlines/' + lab, { done: true });
  assert.deepEqual((await labs()).map((l) => l.slice(1)), [[inDays(1), true], [inDays(8), false]], 'one next time, however often it is ticked');
  await api('PATCH', 'deadlines/' + lab, { done: false });
  assert.deepEqual((await labs()).map((l) => l.slice(1)), [[inDays(1), false]]);

  // FamPay's weekly notices
  const left = async (n) => { const r = await pay(`₹${n} left this week`); return r.amount ?? r.status; };
  assert.equal((await api('POST', 'reminders', { subscription: on('amount') })).status, 200); inbox = [];
  assert.equal(await left(900), 'ask', 'nothing to compare the first one with');
  for (let i = 0; i < 40 && !inbox.some((m) => m.to === '/amount'); i++) await new Promise((r) => setTimeout(r, 50));
  const question = inbox.find((m) => m.to === '/amount'); assert.deepEqual([question.title, question.url], ['How much did you pay?', '/#ask']);
  const unknown = async () => (await api('GET', 'state')).unknown;
  const [first1] = await unknown(), reply = { capture: first1.id, amount: 4500, direction: 'out', category: 'Food', note: 'Tea', day: inDays(0) };
  assert.equal((await api('POST', 'transactions', { ...reply, amount: 0 })).status, 400); assert.equal((await unknown()).length, 1);
  assert.deepEqual((await Promise.all([1, 2].map(() => api('POST', 'transactions', reply)))).map((r) => r.status).sort(), [200, 404], 'a double tap adds it once');
  assert.deepEqual((await unknown()), []);
  const [tea] = (await api('GET', 'state')).transactions.filter((t) => t.note === 'Tea'); assert.deepEqual([tea.amount, tea.at], [4500, first1.at]);
  assert.equal(await left(780), 12000);
  assert.equal(await left(950), 'ask', 'a new week, limit unknown');
  assert.equal((await api('POST', 'transactions', { capture: (await unknown())[0].id, none: true })).status, 200); assert.deepEqual(await unknown(), []);
  await api('PATCH', 'settings', { budget: null, weeklyLimit: 100000 });
  assert.equal(await left(700), 25000);
  assert.equal(await left(940), 6000, 'the first payment of a new week, out of ₹1,000');
  assert.equal(await left(1000), 'balance');

  // FamPay's emails: exact, and counted once with what the phone said
  const mail = (...payments) => fetch(U + '/ingest/gmail', { method: 'POST', headers: { Authorization: 'Bearer dev-ingest-token', 'Content-Type': 'application/json' }, body: JSON.stringify({ payments }) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  const receipt = (id, amount, to, ago = 0) => ({ id, date: new Date(Date.now() - ago * 60000).toISOString(), text: `You paid ₹${amount} to ${to}` });
  const rows = async (...ids) => (await api('GET', 'state')).transactions.filter((t) => ids.includes(t.payee)).map((t) => [t.payee, t.amount, t.category]).sort();
  const count = async () => (await api('GET', 'state')).transactions.length;
  await api('PATCH', 'settings', { budget: null, weeklyLimit: null });
  for (const t of (await api('GET', 'state')).transactions) await api('DELETE', 'transactions/' + t.id); // too recent: these emails would be taken for them
  inbox = [];
  assert.deepEqual(await mail(receipt('r1', 60, 'Email Cafe', 30)), { status: 200, added: 0, payments: 1 });
  assert.equal((await mail(receipt('r1', 60, 'Email Cafe', 30))).payments, 0, 'the same email twice'); assert.deepEqual(await rows('Email Cafe'), [['Email Cafe', 6000, null]]);
  for (let i = 0; i < 40 && !inbox.some((m) => m.to === '/amount'); i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(inbox.filter((m) => m.to === '/amount').map((m) => [m.title, m.body]), [['What was ₹60 for?', 'Paid to Email Cafe']]);
  // the phone could not say how much, and its question is still open
  assert.equal(await left(2000), 'ask'); assert.equal((await mail(receipt('r2', 35, 'Second Cafe'))).payments, 1);
  assert.deepEqual([await unknown(), await rows('Second Cafe')], [[], [['Second Cafe', 3500, null]]]);
  // the phone worked it out, but a missed payment was in it, and it has a label already
  assert.equal(await left(1900), 10000);
  const guess = (await api('GET', 'state')).transactions.find((t) => t.amount === 10000); await api('PATCH', 'transactions/' + guess.id, { label: 'Fun' });
  await mail(receipt('r3', 90, 'Third Cafe')); assert.deepEqual(await rows('Third Cafe'), [['Third Cafe', 9000, 'Fun']]);
  // the person had filled in about how much it was
  assert.equal(await left(5000), 'ask', 'more than before, so a new week');
  await api('POST', 'transactions', { capture: (await unknown())[0].id, amount: 5000, direction: 'out', category: 'Food', note: 'about fifty', day: inDays(0) });
  await mail(receipt('r4', 52, 'Fourth Cafe')); assert.deepEqual(await rows('Fourth Cafe'), [['Fourth Cafe', 5200, 'Food']]);
  assert.equal(await count(), 4);
  // the email came first
  await mail(receipt('r5', 25, 'Fifth Cafe')); assert.equal(await left(4975), 'balance'); assert.equal(await count(), 5);
  await mail(receipt('r6', 12, 'Sixth Cafe')); assert.equal(await left(9000), 'balance', 'also in a new week'); assert.equal(await count(), 6); assert.deepEqual(await unknown(), []);
  assert.equal((await pay('You paid ₹12 to Sixth Cafe')).status, 'repeat');
  assert.equal((await mail({ id: 'r7', date: 'x', text: 'You paid ₹5 to A' }, { id: 'r8', date: new Date().toISOString(), text: 'Payment of ₹5 to A failed' }, null)).payments, 0);
  assert.equal((await mail(...Array(21).fill(receipt('r9', 1, 'A')))).status, 400);
  assert.ok((await api('GET', 'connections')).lastEmail);

  // what the privacy page promises about messages from the phone
  for (const text of ['OTP 482910 for your payment of ₹500', 'Use verification code 482910 for your purchase of ₹500', '₹500: your one-time password is 482910']) assert.equal((await pay(text)).status, 'ignored', text);
  const kept = async () => (await api('GET', 'state')).lastCapture !== null;
  const night = (days) => new Date(new Date(Date.now() + days * 24 * HOUR).setUTCHours(21, 30, 0, 0)).getTime();
  await clockTick(night(28)); assert.equal(await kept(), true);
  await clockTick(night(32)); assert.equal(await kept(), false, 'gone after 30 days, even if the phone never sends anything again');
  assert.ok((await api('GET', 'state')).transactions, 'payments stay');
  console.log('All reminder checks passed.');
} catch (e) { console.error(e); process.exitCode = 1; } finally {
  service.close(); service.closeAllConnections();
  await server.close();
}
