import test from 'node:test';
import assert from 'node:assert/strict';
import { lookBack, summary } from '../public/shared/week.js';

test('which week to look back on', () => {
  const days = { '2026-12-20': '2026-12-14', '2026-12-21': '2026-12-14', '2026-12-22': '2026-12-14', '2026-12-23': null, '2026-12-26': null, '2026-12-27': '2026-12-21', '2027-01-04': '2026-12-28' };
  for (const [today, monday] of Object.entries(days)) assert.equal(lookBack(today), monday, today);
});
test('what happened in it', () => {
  const at = (day, time = '12:00') => new Date(`${day}T${time}:00+05:30`).toISOString();
  const state = { today: '2026-12-21', week: { monday: '2026-12-14', saved: 3, spending: [{ day: '2026-12-09', category: 'Food', spent: 5000 }, { day: '2026-12-13', category: null, spent: 1000 },
    { day: '2026-12-14', category: 'Food', spent: 2000 }, { day: '2026-12-14', category: 'Travel', spent: 3000 }, { day: '2026-12-20', category: 'Food', spent: 1500 }, { day: '2026-12-20', category: null, spent: 9000 }] },
  deadlines: [{ due_day: '2026-12-15', done_at: at('2026-12-14', '00:05') }, { due_day: '2026-12-18', done_at: null }, { due_day: '2026-12-25', done_at: null }, { due_day: '2026-12-11', done_at: null }],
  todos: [{ done_at: at('2026-12-20', '23:55') }, { done_at: at('2026-12-21', '00:05') }, { done_at: null }],
  decisions: [{ reviewed_at: at('2026-12-16'), correct: 1 }, { reviewed_at: at('2026-12-17'), correct: 0 }, { reviewed_at: at('2026-12-10'), correct: 1 }, { reviewed_at: null, correct: null }] };
  const { days, ...rest } = summary(state);
  assert.deepEqual(rest, { sunday: '2026-12-20', spent: 15500, before: 6000, most: { name: 'Food', spent: 3500 }, done: 2, missed: 1, checked: 2, right: 1, saved: 3 });
  assert.deepEqual(days.map((d) => d.spent), [5000, 0, 0, 0, 0, 0, 10500]);
  assert.deepEqual(summary({ ...state, week: { monday: '2026-12-14', spending: [], saved: 0 }, deadlines: [], todos: [], decisions: [] }).most, null);
});
