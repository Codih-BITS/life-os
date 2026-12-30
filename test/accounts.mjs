// Runs LIFE OS locally with a stand-in for Google and checks that accounts cannot reach each other.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { calendar } from './samples.mjs';
import { lookBack } from '../public/shared/week.js';
import { sandbox } from './server.mjs';

const G = 9690, server = sandbox(8790), U = server.url;
let who = 'alice', tamper = {}, nonce, challenge;
const google = createServer(async (req, res) => {
  if (req.url === '/college.ics') return res.end(calendar([['1', 'secret quiz', new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10), 'X1']]));
  let body = ''; for await (const c of req) body += c;
  const { createHash } = await import('node:crypto');
  const ok = createHash('sha256').update(new URLSearchParams(body).get('code_verifier')).digest('base64url') === challenge;
  if (!ok) { res.writeHead(400).end('{}'); return; }
  const claims = { iss: 'https://accounts.google.com', aud: 'test-client', sub: who, nonce, exp: Date.now() / 1000 + 600, ...tamper };
  res.setHeader('Content-Type', 'application/json').end(JSON.stringify({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x` }));
}).listen(G);

const start = (signups) => server.start({ SIGNUPS: signups, GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 's',
  TEST_PUSH_HOST: `localhost:${G}`, GOOGLE_AUTH_URL: `http://localhost:${G}/auth`, GOOGLE_TOKEN_URL: `http://localhost:${G}/token` });
const jarOf = (res, jar = {}) => { for (const c of res.headers.getSetCookie()) { const [k, ...v] = c.split(';')[0].split('='); jar[k] = v.join('='); } return jar; };
const cookies = (jar) => Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');

async function googleLogin(name, jar = {}, query = '', state) {
  who = name;
  const a = await fetch(`${U}/auth/google${query}`, { redirect: 'manual', headers: { Cookie: cookies(jar) } });
  jarOf(a, jar);
  const to = new URL(a.headers.get('location')).searchParams;
  nonce = to.get('nonce'); challenge = to.get('code_challenge');
  const { session, ...rest } = jar; // browsers do not send a Strict cookie on Google's redirect
  const b = await fetch(`${U}/auth/callback?code=c&state=${state ?? to.get('state')}`, { redirect: 'manual', headers: { Cookie: cookies(rest) } });
  jarOf(b, jar);
  return { jar, hash: new URL(b.headers.get('location')).hash };
}
const client = (jar) => async (method, path, data) => {
  const res = await fetch(`${U}/api/${path}`, { method, headers: { Cookie: cookies(jar), ...(data && { 'Content-Type': 'application/json' }) }, body: data && JSON.stringify(data) });
  jarOf(res, jar);
  return { status: res.status, ...(await res.json()) };
};
const ingest = async (token, path, body) => { const r = await fetch(`${U}/ingest/${path}`, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body }); return { code: r.status, ...(await r.json()) }; };

try {
  await start('open');

  // signing up
  const people = {};
  for (const name of ['alice', 'bob']) {
    const { jar, hash } = await googleLogin(name);
    assert.equal(hash, '#welcome');
    const api = client(jar);
    assert.equal((await api('GET', 'state')).status, 401, 'no access before agreeing');
    assert.equal((await api('POST', 'signup', {})).status, 400, 'must agree');
    assert.equal((await api('POST', 'signup', { agree: true })).status, 200);
    people[name] = { jar, api, token: (await api('GET', 'connections')).token };
  }
  const { alice, bob } = people;
  const ownerJar = {}; const owner = client(ownerJar);
  assert.equal((await owner('POST', 'login', { password: 'dev-password' })).status, 200);
  const ownerToken = (await owner('GET', 'connections')).token;
  assert.equal(ownerToken, 'dev-ingest-token', 'the phone already set up keeps working');
  assert.equal((await googleLogin('alice')).hash, '#overview', 'returning user');

  // forged or altered sign-ins
  assert.equal((await googleLogin('alice', {}, '', 'wrong-state')).hash, '#signin-failed');
  for (const bad of [{ aud: 'other-app' }, { nonce: 'x' }, { iss: 'https://evil.example' }, { exp: 1 }]) { tamper = bad; assert.equal((await googleLogin('alice')).hash, '#signin-failed', JSON.stringify(bad)); }
  tamper = {};
  const forged = client({ session: bob.jar.session.replace(/^\d+/, '1') });
  assert.equal((await forged('GET', 'state')).status, 401);
  assert.equal((await ingest(bob.token.replace(/^\d+/, (n) => n - 1), 'payment', 'Paid ₹5 to X')).code, 401);

  // Alice saves one of everything
  const day = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const deadline = { title: 'secret', due_day: day }, tx = { amount: 100, direction: 'out', day, payee: 'secret' };
  const decision = { title: 'secret', choice: 'x', prediction: 'y', confidence: 70, review_day: day };
  const mail = (id) => JSON.stringify({ messages: [{ id, subject: 'secret form', from: 'x', date: new Date().toISOString(), text: 'Deadline is tomorrow' }] });
  for (const [k, v] of [['deadlines', deadline], ['todos', { title: 'secret' }], ['transactions', tx], ['memories', { text: 'secret plan' }], ['decisions', decision]]) assert.equal((await alice.api('POST', k, v)).status, 200, k);
  const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  for (const n of [33, 63, 94]) assert.equal((await alice.api('POST', 'transactions', { ...tx, day: daysAgo(n), payee: 'Secret club', category: 'Fun' })).status, 200);
  assert.equal((await ingest(alice.token, 'gmail', mail('m1'))).added, 1);
  assert.equal((await ingest(alice.token, 'payment', 'Paid ₹77 to Shop. UPI Ref No 612345678901')).status, 'payment');
  assert.equal((await ingest(alice.token, 'payment', '₹500 left this week')).status, 'ask');
  const link = [{ url: 'https://links.example/secret', title: 'secret link', tag: 'secret', added: 1 }];
  assert.equal((await alice.api('POST', 'memories/import', { items: link })).added, 1);
  assert.equal((await alice.api('POST', 'memories/import', { items: link })).added, 0, 'already saved');
  assert.equal((await alice.api('POST', 'memories/import', { items: [{ url: 'javascript:alert(1)' }, { url: 5 }, {}, null, { text: '  ' }] })).added, 0, 'only web links');
  const said = [{ text: 'Locker code on the blue card #hostel', added: Date.UTC(2025, 0, 2) }, { text: 'Locker code on the blue card #hostel' }, { text: 'see https://a.example/x' }];
  assert.equal((await alice.api('POST', 'memories/import', { items: said })).added, 2, 'the same thing once');
  const { added, room } = await alice.api('POST', 'memories/import', { items: said });
  assert.deepEqual([added, (await alice.api('POST', 'memories/import', { items: [] })).room], [0, room], 'nothing twice');
  assert.deepEqual((await alice.api('GET', 'memories?q=locker')).results.map((m) => [m.title, m.kind, m.tags, m.created_at.slice(0, 10)]), [['Locker code on the blue card', 'Note', ' hostel ', '2025-01-02']]);
  // a long document arrives in parts
  const book = { title: 'secret book', text: '#secret #geology', unit: 'page', opening: 'secret opening words', count: 3 };
  const pages = [{ page: 1, last: 1, text: 'secret opening words' }, { page: 2, last: 4, text: 'the middle, about volcanoes' }, { page: 5, last: 5, text: 'the end of it' }];
  const first = await alice.api('POST', 'memories', book), send = (id, from, parts) => alice.api('POST', `parts/${id}`, { from, parts });
  assert.equal((await send(first.id, 0, pages.slice(0, 1))).status, 200);
  const { id: bookId } = await alice.api('POST', 'memories', book); // the first try was cut short, so this one replaces it
  assert.equal((await send(first.id, 1, pages.slice(1))).status, 404);
  for (const [from, to] of [[0, 2], [0, 2], [2, 3]]) assert.equal((await send(bookId, from, pages.slice(from, to))).status, 200, 'also when sent again because the answer got lost');
  assert.deepEqual(await alice.api('GET', `parts/${bookId}?from=0`), { status: 200, parts: pages, more: false });
  assert.equal((await alice.api('POST', 'memories', book)).error, 'You already added this file.');
  for (const parts of [[], [{}], [{ page: 0, last: 1, text: 'x' }], [{ page: 2, last: 1, text: 'x' }], Array(21).fill(pages[0])]) assert.equal((await send(bookId, 3, parts)).status, 400);
  assert.equal((await alice.api('POST', 'memories', { ...book, title: 'too long', count: 2501 })).status, 400);
  for (const [q, places] of [['volcanoes', [[2, 4]]], ['geology volcanoes', [[2, 4]]], ['secret volcanoes', [[2, 4]]]]) {
    const { results: [hit] } = await alice.api('GET', `memories?q=${q}&quick=1`);
    assert.deepEqual([hit.id, hit.passage, hit.places.map((p) => [p.page, p.last])], [bookId, pages[1].text, places], q);
  }
  assert.equal((await alice.api('GET', 'memories?q=volcanoes&kind=Note&quick=1')).results.length, 0);
  const { texts, ...reading } = await alice.api('GET', `parts/${bookId}?page=3`);
  assert.deepEqual([reading, texts.map((t) => t[1])], [{ status: 200, page: 2, last: 4, previous: 1, next: 5 }, [pages[1].text]]);
  // a picture is kept in pieces and read by the model, and only whoever saved it can see it
  const photo = (mark = '') => ({ width: 900, height: 2000, small: 'UklGR'.padEnd(1008, 'A'), full: ('UklGR' + mark).padEnd(200000, 'B') });
  const look = async (jar, path) => { const r = await fetch(`${U}/api/pictures/${path}`, { headers: { Cookie: cookies(jar) } }); return [r.status, r.ok && Buffer.from(await r.arrayBuffer()).toString('base64')]; };
  for (const wrong of [{}, { ...photo(), small: '' }, { ...photo(), full: '<svg onload=alert(1)>' }, { ...photo(), full: 'UklGR<script>' }, { ...photo(), width: 0 }, { ...photo(), full: 'UklGR'.padEnd(1500004, 'A') }]) assert.equal((await alice.api('POST', 'memories', { picture: wrong })).status, 400);
  const { id: photoId } = await alice.api('POST', 'memories', { title: '', text: 'secret #secret', picture: photo() });
  await alice.api('POST', 'memories', { title: 'A blank one', picture: photo('BLANK') });
  assert.deepEqual([await look(alice.jar, photoId), await look(alice.jar, photoId + '?small')], [[200, photo().full], [200, photo().small]]);
  for (let i = 0; i < 7; i++) await alice.api('POST', 'memories/index', {});
  await alice.api('POST', 'memories', { title: 'A busy day', picture: photo('BUSY') });
  assert.equal((await alice.api('POST', 'memories/index', {})).left, 0, 'the app stops asking');
  assert.deepEqual(server.query("SELECT title, page_due, tries FROM memories WHERE picture <> '' ORDER BY id").map((m) => Object.values(m)), [['Hostel no-dues form', 0, 1], ['A blank one', 0, 3], ['A busy day', 1, 0]], 'read, given up on, and waiting for its turn');
  assert.equal((await alice.api('PATCH', `memories/${photoId}`, { title: 'secret notice', body: '#secret', kind: 'Note' })).status, 200);
  assert.equal((await alice.api('PATCH', `memories/${(await alice.api('GET', 'memories?q=plan')).results[0].id}`, { title: 'x', body: 'x', kind: 'Picture' })).status, 400, 'words cannot become a picture');
  assert.deepEqual((await alice.api('GET', 'memories?q=warden')).results.map((m) => [m.title, m.kind, m.picture]), [['secret notice', 'Picture', '900x2000']]);
  // a question is answered from what was found, and says where each part is from
  const ask = (api, q, from) => api('POST', 'answer', { q, from }), locker = (await alice.api('GET', 'memories?q=locker')).results[0], middle = server.query(`SELECT id FROM parts WHERE memory_id = ${bookId} AND page = 2`)[0].id;
  const told = await ask(alice.api, 'What about volcanoes?', [[locker.id, 0], [photoId, 0], [bookId, middle], [bookId, middle]]);
  assert.equal(told.answer, 'It says: the middle, about volcanoes [1]. Nothing else does [1].');
  assert.deepEqual(told.sources.map(({ id, title, unit, place }) => [id, title, unit, place]), [[bookId, 'secret book', 'page', { id: middle, page: 2, last: 4 }]]);
  assert.deepEqual((await ask(alice.api, 'What did the warden say?', [[locker.id, 0], [photoId, 0]])).sources.map((s) => [s.id, s.picture, s.place]), [[photoId, '900x2000', undefined]]);
  assert.deepEqual(await ask(alice.api, 'What about volcanoes?', [[locker.id, 0]]), { status: 200, answer: null }, 'only from what was found');
  assert.equal((await ask(alice.api, 'Busy volcanoes?', [[locker.id, 0]])).status, 503);
  for (const [q, from] of [['', [[1, 0]]], ['x?', undefined], ['x?', 'all'], ['x?', []], ['x?', [[1]]], ['x?', [['1', 0]]], ['x?', [[1, null]]]]) assert.equal((await ask(alice.api, q, from)).status, 400);
  const browser = { endpoint: `http://localhost:${G}/push/alice`, keys: { p256dh: 'B' + 'A'.repeat(86), auth: 'A'.repeat(22) } };
  assert.equal((await alice.api('POST', 'reminders', { subscription: browser, first: true })).status, 200);
  assert.equal((await alice.api('POST', 'feeds', { url: `http://localhost:${G}/college.ics` })).found, 1);
  assert.equal((await alice.api('PATCH', 'settings', { budget: 500000, weeklyLimit: null })).status, 200);
  const connected = await alice.api('GET', 'connections');
  const a = await alice.api('GET', 'state');
  assert.equal(a.reminders, true); assert.equal(a.deadlines.length, 2); assert.equal(a.budget, 500000);
  const memory = (await alice.api('GET', 'memories?q=secret')).results[0];
  assert.ok(memory && a.deadlines[0] && a.todos[0] && a.decisions[0] && a.suggestions[0] && a.transactions.length === 2 && a.year.length > 1);
  assert.deepEqual(a.regular.map((r) => [r.name, r.category, r.amount]), [['Secret club', 'Fun', 100]]);

  // nobody else can see, change or delete it
  for (const other of [bob.api, owner]) {
    const s = await other('GET', 'state');
    for (const k of ['deadlines', 'todos', 'transactions', 'decisions', 'suggestions', 'unlabelled', 'unknown', 'unread', 'year', 'regular']) assert.equal(s[k].length, 0, k);
    assert.deepEqual([s.week?.spending ?? [], s.week?.saved ?? 0, s.week?.monday ?? null], [[], 0, lookBack(s.today)]);
    assert.deepEqual(s.habits, {}); assert.equal(s.lastCapture, null); assert.equal(s.reminders, false); assert.equal(s.budget, null);
    const found = await other('GET', 'memories?q=secret&quick=1');
    assert.deepEqual([found.others.deadlines, found.others.todos, found.others.transactions, found.others.total.n], [[], [], [], 0]);
    assert.deepEqual((await other('GET', 'connections')).feeds, []);
    assert.equal((await other('POST', 'reminders/test', { endpoint: browser.endpoint })).status, 400);
    await other('DELETE', 'reminders', { endpoint: browser.endpoint });
    assert.equal((await other('GET', 'memories?q=secret')).results.length, 0);
    assert.equal((await other('GET', 'memories?q=volcanoes&quick=1')).results.length, 0);
    assert.deepEqual((await other('GET', `parts/${bookId}?from=0`)).parts, []);
    assert.equal((await ask(other, 'What about volcanoes?', [[bookId, middle], [locker.id, 0], [photoId, 0]])).error, 'There is nothing to answer from.');
    assert.ok(!JSON.stringify(await other('GET', 'export')).includes('secret'));
    assert.deepEqual(await look(other === owner ? ownerJar : bob.jar, photoId), [404, false]);
    const attacks = [
      ['PATCH', `deadlines/${a.deadlines[0].id}`, deadline], ['PATCH', `deadlines/${a.deadlines[0].id}`, { done: true }],
      ['PATCH', `todos/${a.todos[0].id}`, { title: 'x' }], ['PATCH', `todos/${a.todos[0].id}`, { done: true }], ['PATCH', `todos/${a.todos[0].id}`, { starred: true }],
      ['PATCH', `transactions/${a.transactions[0].id}`, tx], ['PATCH', `memories/${memory.id}`, { title: 'x', body: 'x', kind: 'Note' }],
      ['PATCH', `decisions/${a.decisions[0].id}`, decision], ['PATCH', `decisions/${a.decisions[0].id}`, { correct: true }],
      ['POST', `suggestions/${a.suggestions[0].id}`, { accept: false }], ['POST', `suggestions/${a.suggestions[0].id}`, { ...deadline, accept: true }],
      ['DELETE', `deadlines/${a.deadlines[0].id}`], ['DELETE', `todos/${a.todos[0].id}`], ['DELETE', `transactions/${a.transactions[0].id}`],
      ['DELETE', `memories/${memory.id}`], ['DELETE', `decisions/${a.decisions[0].id}`],
      ['GET', `memories/${memory.id}`], ['PATCH', `transactions/${a.transactions[0].id}`, { label: 'Food' }], ['PATCH', `memories/${memory.id}`, { pinned: true }],
      ['GET', `parts/${bookId}?page=1`], ['POST', `parts/${bookId}`, { from: 3, parts: pages }], ['POST', `parts/${bookId}`, { from: 0, parts: pages }],
      ['POST', `feeds/${connected.feeds[0].id}`, {}], ['DELETE', `feeds/${connected.feeds[0].id}`],
    ];
    for (const [m, p, d] of attacks) assert.equal((await other(m, p, d)).status, 404, `${m} ${p}`);
  }
  assert.deepEqual(await look({}, photoId), [401, false]);
  const after = await alice.api('GET', 'state');
  for (const k of ['deadlines', 'todos', 'transactions', 'decisions', 'suggestions']) assert.deepEqual(after[k], a[k], `${k} unchanged`);

  assert.equal(after.reminders, true, 'nobody else can turn reminders off');

  // a downloaded copy put into an empty account gives the same things, once, and a damaged one changes nothing
  const { jar: erinJar } = await googleLogin('erin'), erin = client(erinJar); await erin('POST', 'signup', { agree: true });
  const copy = await alice.api('GET', 'export'), KINDS = ['todos', 'deadlines', 'transactions', 'decisions'];
  const putBack = (check) => Promise.all(KINDS.map((table) => erin('POST', 'restore', { table, rows: copy[table], check })));
  assert.deepEqual((await putBack(true)).map((r) => r.new), KINDS.map((k) => copy[k].length), 'the check counts everything as new');
  assert.equal((await erin('GET', 'export')).todos.length, 0, 'the check adds nothing');
  assert.deepEqual((await putBack(false)).map((r) => r.added), KINDS.map((k) => copy[k].length));
  const same = (rows) => rows.map(({ id, from_id, feed_id, feed_uid, nudged, ...row }) => row); // ids are new, and links to other rows are not kept
  const restored = await erin('GET', 'export');
  for (const k of KINDS) assert.deepEqual(same(restored[k]), same(copy[k]), k);
  assert.deepEqual((await putBack(false)).map((r) => r.added), [0, 0, 0, 0], 'the same copy again adds nothing');
  const damaged = await erin('POST', 'restore', { table: 'todos', rows: [{ title: 'fine', created_at: new Date().toISOString() }, { title: '' }] });
  assert.equal(damaged.status, 400);
  assert.equal((await erin('GET', 'export')).todos.length, copy.todos.length, 'a damaged copy changes nothing');
  assert.equal((await erin('POST', 'restore', { table: 'users', rows: [] })).status, 400, 'only kinds of data that can be put back');
  assert.ok(!JSON.stringify(await bob.api('GET', 'export')).includes('secret'), 'it goes only to whoever is logged in');
  const quiz = { title: 'Quiz', due_day: day, created_at: new Date().toISOString() }, quizzes = [quiz, { ...quiz, due_time: '10:00' }];
  assert.equal((await erin('POST', 'restore', { table: 'deadlines', rows: quizzes })).added, 2, 'one name, two deadlines');
  assert.equal((await erin('POST', 'restore', { table: 'deadlines', rows: quizzes })).added, 0);
  assert.equal((await erin('POST', 'restore', { table: 'todos', rows: [], check: true })).room, 2000 - copy.todos.length, 'it says how much room is left');
  // the same for Memory, with the parts of a document and a picture
  const saved = copy.memories.map((m) => (m.unit ? { ...m, count: pages.length } : m)), putMemories = (rows, check) => erin('POST', 'restore', { table: 'memories', rows, check });
  assert.deepEqual((await putMemories(saved, true)).missing, saved.map((_, i) => i));
  assert.equal((await putMemories(saved)).status, 400, 'a picture has to come along');
  assert.equal((await erin('GET', 'export')).memories.length, 0, 'and without it, nothing is added');
  const whole = await Promise.all(saved.map(async (m) => (m.picture ? { ...m, file: { small: photo().small, full: (await look(alice.jar, m.id))[1] } } : m)));
  const all = await putMemories(whole), { ids } = all;
  assert.equal(all.added, saved.length);
  const plain = (rows) => rows.map(({ id, tries, ...row }) => row);
  assert.deepEqual(plain((await erin('GET', 'export')).memories), plain(copy.memories));
  const bookAt = saved.findIndex((m) => m.unit), photoAt = saved.findIndex((m) => m.id === photoId);
  assert.deepEqual((await putMemories(saved, true)).missing, [bookAt], 'a document without its parts is not done yet');
  for (let i = 0; i < 2; i++) assert.equal((await erin('POST', `parts/${ids[bookAt]}`, { from: 0, parts: pages })).status, 200);
  assert.deepEqual((await erin('GET', `parts/${ids[bookAt]}?from=0`)).parts, pages);
  assert.deepEqual(await look(erinJar, ids[photoAt]), await look(alice.jar, photoId));
  assert.equal((await putMemories(saved, true)).new, 0);
  assert.deepEqual([(await putMemories(whole)).added, (await erin('GET', 'export')).memories.length], [0, saved.length], 'the same copy again adds nothing');
  const note = { kind: 'Note', title: 'x', body: 'x', url: null, created_at: new Date().toISOString() };
  for (const wrong of [{ title: '' }, { kind: 'Virus' }, { kind: 'Picture' }, { url: 'javascript:alert(1)' }, { unit: 'metre' }, { created_at: 'yesterday' }]) assert.equal((await putMemories([note, { ...note, ...wrong }])).status, 400, JSON.stringify(wrong));
  assert.equal((await erin('GET', 'export')).memories.length, saved.length, 'a damaged copy changes nothing');
  assert.equal((await erin('DELETE', 'account')).status, 200);

  // the calendar link shows its owner's deadlines, and nothing else opens it
  const file = async (link) => { const r = await fetch(link); return [r.status, await r.text()]; };
  assert.match((await file(connected.calendar))[1], /SUMMARY:X1: secret quiz/);
  const bobs = (await bob.api('GET', 'connections')).calendar;
  assert.ok(!(await file(bobs))[1].includes('secret'));
  assert.equal((await file(bobs.replace(/calendar\/\d+/, (m) => 'calendar/' + (Number(m.split('/')[1]) - 1))))[0], 404);
  assert.equal((await file(`${U}/calendar/${alice.token}.ics`))[0], 404, 'the phone token cannot read');
  assert.equal((await ingest(connected.calendar.split('/').pop().replace('.ics', ''), 'payment', 'Paid ₹5 to X')).code, 401, 'and the calendar link cannot write');

  // the same reference, email, link or balance for two people is two separate things
  assert.equal((await bob.api('POST', 'memories/import', { items: link })).added, 1);
  assert.equal((await bob.api('POST', 'memories/import', { items: said })).added, 2, 'what one person saved does not matter to another');
  assert.equal((await ingest(bob.token, 'payment', 'Paid ₹77 to Shop. UPI Ref No 612345678901')).status, 'payment');
  assert.equal((await ingest(bob.token, 'gmail', mail('m1'))).added, 1);
  assert.equal((await ingest(bob.token, 'payment', '₹400 left this week')).status, 'ask');
  const [question] = (await bob.api('GET', 'state')).unknown, reply = { capture: question.id, amount: 5000, direction: 'out', category: 'Food', note: '', day: '2026-12-01' };
  assert.equal((await alice.api('POST', 'transactions', reply)).status, 404, 'nobody else can answer it');
  assert.equal((await alice.api('POST', 'transactions', { capture: question.id, none: true })).status, 404);
  assert.deepEqual((await bob.api('GET', 'state')).unknown.map((u) => u.id), [question.id]);

  // a prediction can stand on its own, but something has to be said
  const guess = { title: '', choice: '', prediction: 'It rains on the last day', confidence: 80, review_day: day };
  assert.equal((await bob.api('POST', 'decisions', guess)).status, 200);
  assert.deepEqual((await bob.api('GET', 'state')).decisions.map((d) => [d.title, d.choice, d.confidence]), [['It rains on the last day', '', 80]]);
  for (const wrong of [{ prediction: '' }, { prediction: '', choice: 'x', title: 'x' }, { confidence: 85 }, { review_day: 'soon' }]) assert.equal((await bob.api('POST', 'decisions', { ...guess, ...wrong })).status, 400);
  // questions are free to ask, up to a point
  const bobsNote = (await bob.api('GET', 'memories?q=locker')).results[0].id, asked = await Promise.all(Array.from({ length: 52 }, () => ask(bob.api, 'What is the locker code?', [[bobsNote, 0]])));
  assert.deepEqual([200, 429].map((status) => asked.filter((x) => x.status === status).length), [49, 3], 'one was used up before, on something that was not there');
  // replacing a token
  await bob.api('POST', 'token');
  assert.equal((await ingest(bob.token, 'payment', 'Paid ₹5 to X')).code, 401);
  bob.token = (await bob.api('GET', 'connections')).token;
  assert.equal((await ingest(bob.token, 'payment', 'Paid ₹5 to X')).code, 200);

  // the owner links Google; nobody can link an account that is taken
  assert.equal((await googleLogin('bob', ownerJar, '?link=1')).hash, '#link-taken');
  assert.equal((await googleLogin('owner-google', ownerJar, '?link=1')).hash, '#connect');
  const viaGoogle = await googleLogin('owner-google');
  assert.equal((await client(viaGoogle.jar)('GET', 'connections')).owner, true);
  assert.equal((await googleLogin('mallory', {}, '?link=1')).hash, '#signin-failed', 'linking needs a login');

  // deleting an account
  const oldSession = { ...alice.jar };
  assert.equal((await owner('DELETE', 'account')).status, 400);
  assert.equal((await alice.api('GET', `parts/${bookId}?from=0`)).parts.length, 3, 'unchanged by anyone');
  assert.equal((await alice.api('DELETE', `memories/${bookId}`)).status, 200);
  assert.equal(server.query('SELECT COUNT(*) n FROM parts')[0].n, 0, 'the parts go with it');
  assert.equal((await alice.api('DELETE', `memories/${photoId}`)).status, 200);
  assert.equal(server.query(`SELECT COUNT(*) n FROM pictures WHERE memory_id = ${photoId}`)[0].n, 0, 'and so do pictures');
  await send((await alice.api('POST', 'memories', book)).id, 0, pages);
  assert.equal(server.query('SELECT COUNT(*) n FROM parts')[0].n, 3);
  assert.equal((await alice.api('DELETE', 'account')).status, 200);
  const tables = server.query("SELECT t.name FROM sqlite_master t WHERE t.type = 'table' AND EXISTS (SELECT 1 FROM pragma_table_info(t.name) WHERE name = 'user_id')");
  assert.ok(tables.length >= 10);
  for (const { name } of tables) assert.equal(server.query(`SELECT COUNT(*) n FROM ${name} WHERE user_id = ${parseInt(alice.token)}`)[0].n, 0, `nothing is left in ${name}`);
  assert.equal((await client(oldSession)('GET', 'state')).status, 401);
  assert.equal((await ingest(alice.token, 'payment', 'Paid ₹5 to X')).code, 401);
  assert.equal((await file(connected.calendar))[0], 404);
  assert.equal((await bob.api('GET', 'state')).transactions.length, 2, 'others keep their data');
  const again = await googleLogin('alice'); await client(again.jar)('POST', 'signup', { agree: true });
  const fresh = await client(again.jar)('GET', 'state');
  assert.equal(fresh.deadlines.length, 0); assert.equal(fresh.reminders, false, 'reminders went with the account');
  assert.equal((await client(oldSession)('GET', 'state')).status, 401, 'old login cannot open the new account');
  // someone who asks for far too much is told to wait, and nobody else notices
  // The count starts again with every minute on the clock, so if that happens in between, it takes up to twice as many.
  const answers = []; while (answers.length < 680 && !answers.includes(429)) answers.push(...await Promise.all(Array.from({ length: 40 }, () => client(again.jar)('GET', 'connections').then((x) => x.status))));
  assert.ok(answers.includes(200) && answers.includes(429), 'at most 300 a minute');
  assert.equal((await bob.api('GET', 'connections')).status, 200);

  // sign-ups closed
  const pending = await googleLogin('dave');
  await server.stop();
  await start('closed');
  assert.equal((await googleLogin('carol')).hash, '#closed');
  assert.equal((await client(pending.jar)('POST', 'signup', { agree: true })).status, 400);
  assert.equal((await googleLogin('bob')).hash, '#overview', 'existing people can still sign in');
  console.log('All account checks passed.');
} catch (e) { console.error(e); process.exitCode = 1; } finally {
  google.close(); google.closeAllConnections();
  await server.close();
}
