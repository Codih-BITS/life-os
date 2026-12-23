import test from 'node:test';
import assert from 'node:assert/strict';
import { findDate, parseQuickAdd } from '../public/shared/dates.js';
import { parseBalance, parseDeadlineEmail, parsePayment } from '../src/parse.js';

const pay = (s) => { const p = parsePayment(s); return p && [p.amount, p.direction, p.payee]; };

test('payments out', () => {
  assert.deepEqual(pay('Payment Successful\nYou paid ₹120 to Ramesh Stores'), [12000, 'out', 'Ramesh Stores']);
  assert.deepEqual(pay('₹1,249.50 sent to ramesh.k@okaxis on 23 Dec'), [124950, 'out', 'ramesh.k@okaxis']);
  assert.deepEqual(pay('Rs. 45 debited from your account and credited to Campus Cafe. UPI Ref No 612345678901'), [4500, 'out', 'Campus Cafe']);
  assert.deepEqual(pay('Payment of Rs 60 to Looters was successful'), [6000, 'out', 'Looters']);
  assert.deepEqual(pay('Paid ₹30 successfully'), [3000, 'out', '']);
  assert.deepEqual(pay('Paid to Zomato ₹310'), [31000, 'out', 'Zomato']);
});
test('payments in', () => {
  assert.deepEqual(pay('Money received\nAsha paid you ₹500'), [50000, 'in', 'Asha']);
  assert.deepEqual(pay('You received ₹200 from Mom'), [20000, 'in', 'Mom']);
  assert.deepEqual(pay('Refund of ₹99 from Swiggy'), [9900, 'in', 'Swiggy']);
});
test('not completed payments', () => {
  for (const s of ['Payment of ₹50 to Ravi failed', 'Ravi requested ₹50', 'Win up to ₹500 when you paid', 'Your OTP is 1234', 'New card designs are here', 'Get ₹20 now'])
    assert.equal(parsePayment(s), null, s);
});
test('reference numbers', () => {
  assert.equal(parsePayment('Paid ₹10 to A. UPI Ref No: 612345678901').ref, '612345678901');
  assert.equal(parsePayment('Paid ₹10 to A. Transaction successful').ref, null);
});

test('weekly balance notices', () => {
  assert.equal(parseBalance('₹1,041.50 left this week\nSpend wisely 🤠'), 104150);
  assert.equal(parseBalance('You paid ₹41 to Asha'), null);
  assert.equal(parsePayment('₹42 left this week\nJust keeping you posted 👀'), null);
});

const base = '2026-12-23'; // Wednesday
test('dates', () => {
  const d = (s) => { const f = findDate(s, base); return f && [f.day, f.time]; };
  assert.deepEqual(d('28 dec 5pm'), ['2026-12-28', '17:00']);
  assert.deepEqual(d('5th January, 11:59 PM'), ['2027-01-05', '23:59']);
  assert.deepEqual(d('January 5, 2027'), ['2027-01-05', null]);
  assert.deepEqual(d('31/12/2026 at 23:59'), ['2026-12-31', '23:59']);
  assert.deepEqual(d('tomorrow 9.30 am'), ['2026-12-24', '09:30']);
  assert.deepEqual(d('friday'), ['2026-12-25', null]);
  assert.deepEqual(d('31/02/2027'), null);
  assert.deepEqual(d('12 am 1 jan'), ['2027-01-01', '00:00']);
  assert.deepEqual(d('no date here'), null);
});
test('quick add', () => {
  assert.deepEqual(parseQuickAdd('DBMS assignment due 28 dec 5pm', base), { title: 'DBMS assignment', day: '2026-12-28', time: '17:00', repeats: '' });
  assert.deepEqual(parseQuickAdd('Pay hostel fee by friday', base), { title: 'Pay hostel fee', day: '2026-12-25', time: null, repeats: '' });
  assert.deepEqual(parseQuickAdd('Call home', base), { title: 'Call home', day: null, time: null, repeats: '' });
});
test('email deadlines', () => {
  const e = (subject, text) => { const r = parseDeadlineEmail({ subject, text, day: base }); return r && [r.day, r.time]; };
  assert.deepEqual(e('Internship form', 'Hi all.\nThe last date to apply is 30th December 2026, 6 PM.'), ['2026-12-30', '18:00']);
  assert.deepEqual(e('Assignment 3', 'Deadline:\n2 January 2027'), ['2027-01-02', null]);
  assert.deepEqual(e('Fest on 28 December', 'Come join us!'), null);
  assert.deepEqual(e('Old', 'The deadline was 1 December 2026.'), null);
});
