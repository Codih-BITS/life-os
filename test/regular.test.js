import test from 'node:test';
import assert from 'node:assert/strict';
import { regular } from '../public/shared/regular.js';

const TODAY = '2026-12-24';
const paid = (name, amount, ...days) => days.map((day) => ({ name, amount, day, category: 'Subscriptions' }));
/** What is found, as "name amount next". Payments may be given in any order. */
const find = (payments, today = TODAY) => regular(payments.flat().sort((a, b) => b.day.localeCompare(a.day)), today).map((r) => `${r.name} ${r.amount} ${r.next}`);

test('the same amount every month', () => {
  assert.deepEqual(find([paid('Netflix', 19900, '2026-10-05', '2026-11-05', '2026-12-05')]), ['Netflix 19900 2027-01-05']);
  assert.deepEqual(regular(paid('Netflix', 19900, '2026-12-05', '2026-11-05', '2026-10-05'), TODAY), [{ name: 'Netflix', category: 'Subscriptions', amount: 19900, next: '2027-01-05' }]);
  assert.deepEqual(find([paid('netflix', 19900, '2026-10-05', '2026-11-05'), paid('Netflix', 19900, '2026-12-05')]), ['Netflix 19900 2027-01-05'], 'however it is written');
  assert.deepEqual(find([paid('Rent', 500000, '2026-09-30', '2026-10-31', '2026-11-30')]), ['Rent 500000 2026-12-30']);
});
test('an amount that changed a little', () => {
  assert.deepEqual(find([paid('Mess', 320000, '2026-10-03'), paid('Mess', 345000, '2026-11-01'), paid('Mess', 338000, '2026-12-04')]), ['Mess 338000 2027-01-04']);
  assert.deepEqual(find([paid('Netflix', 19900, '2026-09-08', '2026-10-08', '2026-11-08'), paid('Netflix', 21900, '2026-12-08')], '2026-12-09'), ['Netflix 21900 2027-01-08'], 'once, not at both prices');
  assert.deepEqual(find([paid('Friend', 10000, '2026-10-05', '2026-12-05'), paid('Friend', 13000, '2026-11-05')]), [], 'too different');
});
test('a price that went up a lot', () => {
  const before = paid('Netflix', 19900, '2026-09-20', '2026-10-20', '2026-11-20');
  assert.deepEqual(find([before]), ['Netflix 19900 2026-12-20'], 'a few days late');
  assert.deepEqual(find([before, paid('Netflix', 29900, '2026-12-20')]), [], 'the old price is not expected any more');
});
test('a canteen that is paid every day', () => {
  const days = Array.from({ length: 28 }, (_, i) => `2026-12-${String(24 - i % 24).padStart(2, '0')}`);
  assert.deepEqual(find([paid('Canteen', 6000, ...days)]), []);
  assert.deepEqual(find([paid('Canteen', 6000, '2026-10-05', '2026-10-19', '2026-11-05', '2026-11-19', '2026-12-05', '2026-12-19')]), [], 'or every two weeks');
});
test('only two payments', () => {
  assert.deepEqual(find([paid('Netflix', 19900, '2026-11-05', '2026-12-05')]), []);
  assert.deepEqual(find([]), []);
});
test('a skipped month', () => {
  assert.deepEqual(find([paid('Netflix', 19900, '2026-09-05', '2026-10-05', '2026-12-05')]), [], 'could be a coincidence');
  assert.deepEqual(find([paid('Netflix', 19900, '2026-07-05', '2026-08-05', '2026-09-05', '2026-10-05', '2026-12-05')]), ['Netflix 19900 2027-01-05']);
  assert.deepEqual(find([paid('Netflix', 19900, '2026-08-05', '2026-10-05', '2026-11-05', '2026-12-05')]), ['Netflix 19900 2027-01-05'], 'before three in a row it does not matter');
});
test('something that has ended', () => {
  const gym = paid('Gym', 80000, '2026-09-19', '2026-10-19', '2026-11-19');
  assert.deepEqual(find([gym], '2026-12-24'), ['Gym 80000 2026-12-19']);
  assert.deepEqual(find([gym], '2026-12-25'), []);
});
test('a phone plan of 28 days', () => {
  assert.deepEqual(find([paid('Airtel', 29900, '2026-10-20', '2026-11-17', '2026-12-15')]), ['Airtel 29900 2027-01-12']);
});
test('several under one name', () => {
  const google = [paid('Google Play', 8900, '2026-10-12', '2026-11-12', '2026-12-12'), paid('Google Play', 13000, '2026-10-02', '2026-11-02', '2026-12-02'), paid('Google Play', 2900, '2026-11-24')];
  assert.deepEqual(find(google), ['Google Play 13000 2027-01-02', 'Google Play 8900 2027-01-12'], 'the next one first');
  assert.deepEqual(find([paid('Friend', 10000, '2026-10-05', '2026-12-05'), paid('Friend', 11000, '2026-11-05'), paid('Friend', 10500, '2026-12-01')]), [], 'only the very same price');
});
