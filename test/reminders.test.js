import test from 'node:test';
import assert from 'node:assert/strict';
import { b64, unb64 } from '../src/bytes.js';
import { encrypt, pushAddress } from '../src/push.js';
import { nudge, summary } from '../src/reminders.js';

test('encryption matches the example in RFC 8291', async () => {
  const pub = unb64('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const jwk = { kty: 'EC', crv: 'P-256', x: b64(pub.slice(1, 33)), y: b64(pub.slice(33)) };
  const load = (key, uses) => crypto.subtle.importKey('jwk', key, { name: 'ECDH', namedCurve: 'P-256' }, true, uses);
  const keys = { publicKey: await load(jwk, []), privateKey: await load({ ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, ['deriveBits']) };
  const out = await encrypt('When I grow up, I want to be a watermelon',
    { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
    { keys, salt: unb64('DGv6ra1nlYgDCS1FRnbzlw') });
  assert.equal(b64(out), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});
test('only the browser makers’ push services are contacted', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-pn1p.notify.windows.com/w/?token=x', 'https://web.push.apple.com/x']) assert.ok(pushAddress({}, ok), ok);
  for (const no of ['http://fcm.googleapis.com/x', 'https://evil.example/x', 'https://notgoogleapis.com/x', 'https://googleapis.com.evil.example/x', 'http://169.254.169.254/', 'http://localhost:1/x', '', null, {}]) assert.ok(!pushAddress({}, no), String(no));
});
test('daily summary', () => {
  const make = (deadlines, decisions = [], unlabelled = 0) => summary('2026-12-23', { deadlines: deadlines.map(([title, due_day, due_time]) => ({ title, due_day, due_time })), decisions, unlabelled });
  assert.equal(make([]), null);
  assert.equal(make([], [], 5), null, 'labels alone are not worth interrupting for');
  assert.equal(make([['Far', '2026-12-25']]), null);
  assert.equal(make([['Old', '2026-12-10']]), null, 'no daily nagging about something long overdue');
  assert.equal(make([['Slipped', '2026-12-22']]).title, '1 deadline overdue');
  const m = make([['Old', '2026-12-10'], ['Lab record', '2026-12-23'], ['OS quiz', '2026-12-24', '10:00'], ['Viva', '2026-12-26']], [{ title: 'Laptop', prediction: 'It lasts', review_day: '2026-12-20' }], 2);
  assert.equal(m.title, '1 due today');
  assert.equal(m.body, 'Today: Lab record\nTomorrow: OS quiz (10:00 am)\nIn 3 days: Viva\nOverdue: Old\nTo look back on: Laptop\n2 payments without a label');
  assert.equal(m.url, '/#overview');
  const look = { title: 'Laptop', prediction: 'It lasts', review_day: '2026-12-16' };
  assert.deepEqual([make([], [look]).title, make([], [look]).url], ['How did it turn out?', '/#decisions']);
  assert.equal(make([], [{ ...look, review_day: '2026-12-18' }]), null, 'then only once a week');
  assert.equal(make([], [{ ...look, prediction: '', review_day: '2026-12-23' }]).title, 'Time to decide');
});
test('nudge before a timed deadline', () => {
  const d = { id: 4, title: 'OS quiz', due_day: '2026-12-24', due_time: '00:30' };
  assert.equal(nudge(d, '2026-12-23T22:35').body, 'Due in about 2 hours');
  assert.equal(nudge(d, '2026-12-23T23:50').body, 'Due in 40 minutes');
});
