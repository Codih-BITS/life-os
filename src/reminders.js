// Decides who to remind, about what, and when. All times are India time.
import { addDays, daysBetween, IST_OFFSET, toDay } from '../public/shared/dates.js';
import { clock, plural, rupees } from '../public/shared/format.js';
import { CATEGORIES } from '../public/shared/categories.js';
import { push, pushReady } from './push.js';

const AHEAD = 2 * 3600e3; // how long before a timed deadline to nudge
const names = (items) => items.slice(0, 3).map((d) => d.title + (d.due_time ? ` (${clock(d.due_time)})` : '')).join(', ') + (items.length > 3 ? ` and ${items.length - 3} more` : '');

/** The daily summary, or null on a day with nothing worth interrupting for. */
export function summary(today, { deadlines, decisions, unlabelled }) {
  const on = (n) => deadlines.filter((d) => d.due_day === addDays(today, n));
  const [now, next, soon] = [on(0), on(1), on(3)];
  const late = deadlines.filter((d) => d.due_day < today);
  const choose = decisions.filter((d) => !d.prediction), check = decisions.filter((d) => d.prediction);
  // Things left undone are listed, but on their own they only interrupt on the day and then once a week.
  const again = (d) => daysBetween(d.review_day, today) % 7 === 0;
  const title = now.length ? `${now.length} due today` : next.length ? `${next.length} due tomorrow` : soon.length ? `${soon.length} due in 3 days`
    : on(-1).length ? `${plural(late.length, 'deadline')} overdue` : choose.some(again) ? 'Time to decide' : check.some(again) ? 'How did it turn out?' : null;
  if (!title) return null;
  const lines = [
    now.length && `Today: ${names(now)}`, next.length && `Tomorrow: ${names(next)}`, soon.length && `In 3 days: ${names(soon)}`, late.length && `Overdue: ${names(late)}`,
    choose.length && `To decide: ${names(choose)}`, check.length && `To look back on: ${names(check)}`, unlabelled > 0 && `${plural(unlabelled, 'payment')} without a label`,
  ].filter(Boolean);
  return { title, body: lines.join('\n'), tag: 'today', url: now.length || next.length || soon.length || on(-1).length ? '/#overview' : '/#decisions' };
}

export function nudge(d, at) {
  const minutes = Math.round((Date.parse(`${d.due_day}T${d.due_time}Z`) - Date.parse(`${at}Z`)) / 60000);
  return {
    title: `${d.title} at ${clock(d.due_time)}`, body: `Due in ${minutes < 90 ? plural(minutes, 'minute') : `about ${Math.round(minutes / 60)} hours`}`,
    tag: `deadline-${d.id}`, url: '/#deadlines', actions: [{ action: `done/${d.id}`, title: 'Mark done' }],
  };
}

const listed = (ids) => JSON.stringify([...new Set(ids)]);
const among = 'IN (SELECT value FROM json_each(?))';

/** Sends to every browser each person has reminders on. messages: [[user id, message, minutes worth delivering]] */
async function deliver(env, messages) {
  if (!messages.length) return;
  const { results: subs } = await env.DB.prepare(`SELECT * FROM push_subscriptions WHERE user_id ${among}`).bind(listed(messages.map(([uid]) => uid))).all();
  const jobs = messages.flatMap(([uid, message, minutes]) => subs.filter((s) => s.user_id === uid).map((s) => [s, message, minutes]));
  // The free plan allows 50 requests to other servers per run.
  await push(env, jobs.slice(0, 40));
}

/** Runs every few minutes. Sends timed nudges and, at each person's chosen hour, their summary. */
export async function remind(env, now = new Date()) {
  if (!pushReady(env)) return;
  const db = env.DB, today = toDay(now);
  const at = (ms) => new Date(now.getTime() + IST_OFFSET + ms).toISOString().slice(0, 16);
  const hour = Number(at(0).slice(11, 13));
  const [soon, people] = (await db.batch([
    db.prepare(`SELECT id, user_id, title, due_day, due_time FROM deadlines WHERE done_at IS NULL AND due_time IS NOT NULL AND nudged = 0
      AND due_day IN (?, ?) AND due_day || 'T' || due_time > ? AND due_day || 'T' || due_time <= ?
      AND user_id IN (SELECT user_id FROM push_subscriptions) LIMIT 10`).bind(today, addDays(today, 1), at(0), at(AHEAD)),
    db.prepare(`SELECT id FROM users WHERE remind_hour <= ? AND COALESCE(reminded_day, '') < ? AND id IN (SELECT user_id FROM push_subscriptions) LIMIT 10`).bind(hour, today),
  ])).map((r) => r.results);
  if (!soon.length && !people.length) return;

  const ids = listed(people.map((p) => p.id));
  const [deadlines, decisions, unlabelled] = people.length ? (await db.batch([
    db.prepare(`SELECT user_id, title, due_day, due_time FROM deadlines WHERE user_id ${among} AND done_at IS NULL AND due_day <= ? ORDER BY due_day, due_time IS NULL, due_time`).bind(ids, addDays(today, 3)),
    db.prepare(`SELECT user_id, title, prediction, review_day FROM decisions WHERE user_id ${among} AND correct IS NULL AND review_day <= ? ORDER BY review_day`).bind(ids, today),
    db.prepare(`SELECT user_id, COUNT(*) n FROM transactions WHERE user_id ${among} AND direction = 'out' AND category IS NULL GROUP BY user_id`).bind(ids),
  ])).map((r) => r.results) : [[], [], []];
  const summaries = people.map(({ id }) => {
    const mine = (rows) => rows.filter((r) => r.user_id === id);
    return [id, summary(today, { deadlines: mine(deadlines), decisions: mine(decisions), unlabelled: mine(unlabelled)[0]?.n ?? 0 }), 600];
  }).filter(([, message]) => message);

  // Marked before sending: missing one reminder is better than repeating it every few minutes.
  await db.batch([
    db.prepare(`UPDATE deadlines SET nudged = 1 WHERE id ${among}`).bind(listed(soon.map((d) => d.id))),
    db.prepare(`UPDATE users SET reminded_day = ? WHERE id ${among}`).bind(today, ids),
  ]);
  await deliver(env, [...soon.map((d) => [d.user_id, nudge(d, at(0)), 110]), ...summaries]);
}

/** For a payment that FamPay gave no way to work out. */
export async function askAmount(env, uid) {
  if (!pushReady(env)) return;
  await deliver(env, [[uid, { title: 'How much did you pay?', body: 'Tap to add the amount and what it was for', tag: 'payment-amount', url: '/#ask' }, 720]]);
}

/** "What was it for?", straight after a payment, with the two likeliest answers as buttons. */
export async function askAbout(env, uid, id) {
  if (!pushReady(env)) return;
  const db = env.DB;
  const [tx, usual, common, subs] = (await db.batch([
    db.prepare("SELECT id, amount, payee FROM transactions WHERE id = ? AND user_id = ? AND direction = 'out' AND category IS NULL").bind(id, uid),
    db.prepare(`SELECT category FROM transactions WHERE user_id = ? AND category IS NOT NULL AND payee <> ''
      AND payee = (SELECT payee FROM transactions WHERE id = ?) ORDER BY at DESC LIMIT 1`).bind(uid, id),
    db.prepare('SELECT category FROM transactions WHERE user_id = ? AND category IS NOT NULL AND day > ? GROUP BY category ORDER BY COUNT(*) DESC LIMIT 2').bind(uid, addDays(toDay(new Date()), -90)),
    db.prepare('SELECT 1 FROM push_subscriptions WHERE user_id = ? LIMIT 1').bind(uid),
  ])).map((r) => r.results);
  if (!tx.length || !subs.length) return;
  const t = tx[0];
  const likely = [...new Set([...usual, ...common].map((r) => r.category).concat(CATEGORIES))].slice(0, 2);
  await deliver(env, [[uid, {
    title: `What was ${rupees(t.amount)} for?`, body: t.payee ? `Paid to ${t.payee}` : 'Tap to label this payment', tag: `payment-${t.id}`, url: '/#ask',
    actions: likely.map((c) => ({ action: `label/${t.id}/${c}`, title: c })),
  }, 720]]);
}

/** A test message to one browser. Returns whether it was accepted for delivery. */
export async function testReminder(env, uid, endpoint) {
  const sub = await env.DB.prepare('SELECT * FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').bind(uid, endpoint).first();
  if (!sub) return false;
  const [result] = await push(env, [[sub, { title: 'Reminders are on', body: 'This is how LIFE OS will reach you.', tag: 'test', url: '/#overview' }, 5]]);
  return result === 'sent';
}
