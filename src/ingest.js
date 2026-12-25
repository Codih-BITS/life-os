// What the phone and the Gmail script send in. Their token can add data but never read any.
import { toDay } from '../public/shared/dates.js';
import { gmailToken, ingestUser } from './auth.js';
import { bad, body, HttpError, json, limit, str } from './http.js';
import { parseBalance, parseDeadlineEmail, parsePayment } from './parse.js';
import { askAbout, askAmount } from './reminders.js';

const MOST_A_DAY = 500;
const SAME = 5 * 60000; // a notification and an email this close together can be about the same payment
// Payments from an email that the phone has said nothing about. The others have the time of the phone's message.
const MAILED = `SELECT 1 FROM transactions t WHERE user_id = ? AND at > ? AND source = 'gmail'
  AND NOT EXISTS (SELECT 1 FROM captures c WHERE c.user_id = t.user_id AND c.created_at = t.at)`;
const mailLink = (v) => (typeof v === 'string' && v.startsWith('https://mail.google.com/') ? v.slice(0, 500) : null);

export async function ingest(request, env, url, ctx) {
  if (url.pathname === '/ingest/gmail/connect' && request.method === 'POST') {
    await limit(env, 'ip:' + (request.headers.get('CF-Connecting-IP') ?? 'local'));
    const mine = await gmailToken(env, (await body(request)).code);
    if (!mine) throw new HttpError(401, 'This link is too old.');
    return json({ token: mine }, 200, { 'Cache-Control': 'no-store' });
  }
  const token = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  const user = await ingestUser(env, token?.trim());
  if (!user) throw new HttpError(401, 'Wrong token.');
  await limit(env, 'ingest:' + user.id);
  if (request.method !== 'POST') throw new HttpError(405, 'Use POST.');
  if (url.pathname === '/ingest/payment') {
    const result = await ingestPayment(request, env.DB, user);
    if (result.id) ctx.waitUntil(askAbout(env, user.id, result.id));
    else if (result.status === 'ask') ctx.waitUntil(askAmount(env, user.id));
    return json(result);
  }
  if (url.pathname === '/ingest/gmail') {
    const { fresh, ...result } = await ingestGmail(request, env.DB, user.id);
    // One at a time, or two could count the same reminder twice
    ctx.waitUntil((async () => { for (const id of fresh.slice(-3)) await askAbout(env, user.id, id); })());
    return json(result);
  }
  throw new HttpError(404, 'Not found.');
}

const OTP = /\botp\b|\bone[- ]time (?:password|passcode|code|pin)\b|\bverification code\b/i;

/** What is only useful for a short while. The privacy page promises these times. */
export async function forgetOld(db, now) {
  await db.prepare('DELETE FROM login_failures WHERE at < ?').bind(new Date(now - 15 * 60000).toISOString()).run();
  // Once a day, at 3 am in India, because it reads every row
  if (now.getUTCHours() === 21 && now.getUTCMinutes() >= 30 && now.getUTCMinutes() < 40) {
    await db.prepare('DELETE FROM captures WHERE created_at < ?').bind(new Date(now - 30 * 864e5).toISOString()).run();
  }
}

/** Returns what the message was, with the id of the payment if it was one. */
async function ingestPayment(request, db, { id: uid, weekly_limit: weeklyLimit }) {
  const raw = (await request.text()).trim().slice(0, 2000);
  if (!raw) bad('Empty message.');
  const now = new Date();
  const at = now.toISOString();
  // A phone sends a few dozen a day. A runaway macro must not use up what the free plan allows everyone.
  const { n } = await db.prepare('SELECT COUNT(*) n FROM captures WHERE user_id = ? AND created_at > ?').bind(uid, new Date(now - 864e5).toISOString()).first();
  if (n >= MOST_A_DAY) throw new HttpError(429, 'Too many messages in one day.');
  const log = (status, txId = null) =>
    db.prepare('INSERT INTO captures (raw, status, tx_id, created_at, user_id) VALUES (?, ?, ?, ?, ?)').bind(raw, status, txId, at, uid).run();

  // Anything without an amount of money may be a private chat or alert: note that it came, never its text.
  // Our own question about a payment also mentions money, and reading it back would go round in circles.
  // One-time passwords often come with an amount. They are nobody's business.
  if (OTP.test(raw) || !/₹|\brs\.?\s*\d|\binr\b/i.test(raw) || /What was ₹[\d,.]+ for\?/.test(raw)) {
    await db.prepare("INSERT INTO captures (raw, status, created_at, user_id) VALUES ('', 'ignored', ?, ?)").bind(at, uid).run();
    return { status: 'ignored' };
  }

  // Android re-posts a notification when it updates, so an identical text within a minute is a repeat.
  const repeat = await db.prepare("SELECT 1 FROM captures WHERE user_id = ? AND raw = ? AND created_at > ? AND status <> 'repeat'")
    .bind(uid, raw, new Date(now - 60000).toISOString()).first();
  if (repeat) { await log('repeat'); return { status: 'repeat' }; }

  const balance = parseBalance(raw);
  if (balance !== null) return ingestBalance(db, uid, balance, now, log, weeklyLimit);

  const p = parsePayment(raw);
  if (!p) { await log('unread'); return { status: 'unread' }; }

  // A balance notice for this same payment may have come first: fill in its details instead of counting it twice.
  const guess = p.direction === 'out' && await db.prepare(`UPDATE transactions SET payee = ?, ref = ?, source = 'phone' WHERE id =
    (SELECT id FROM transactions WHERE user_id = ? AND source = 'balance' AND amount = ? AND at > ? ORDER BY at DESC LIMIT 1) RETURNING id`)
    .bind(p.payee, p.ref, uid, p.amount, new Date(now - 180000).toISOString()).first();
  if (guess) { await log('payment', guess.id); return { status: 'payment', id: guess.id, ...p }; }

  // Or its email did.
  const mailed = await db.prepare(`${MAILED} AND direction = ? AND amount = ?`).bind(uid, new Date(now - SAME).toISOString(), p.direction, p.amount).first();
  if (mailed) { await log('repeat'); return { status: 'repeat' }; }

  const r = await db.prepare(`INSERT INTO transactions (amount, direction, payee, day, at, source, ref, user_id)
    VALUES (?, ?, ?, ?, ?, 'phone', ?, ?) ON CONFLICT (user_id, ref) DO NOTHING`).bind(p.amount, p.direction, p.payee, toDay(now), at, p.ref, uid).run();
  if (!r.meta.changes) { await log('repeat'); return { status: 'repeat' }; }
  await log('payment', r.meta.last_row_id);
  return { status: 'payment', id: r.meta.last_row_id, ...p };
}

/** Works out what was spent from the drop since the last "left this week" notice. */
async function ingestBalance(db, uid, balance, now, log, weeklyLimit) {
  const last = await db.prepare("SELECT raw, created_at FROM captures WHERE user_id = ? AND raw LIKE '%left this week%' ORDER BY id DESC LIMIT 1").bind(uid).first();
  let spent = 0, unknown = !last; // the very first notice has nothing before it to compare with
  if (last) {
    const before = parseBalance(last.raw);
    const newWeek = balance > before || now - new Date(last.created_at) > 7 * 864e5;
    // After the weekly reset, the first payment is the gap below the limit, if the person has told us their limit.
    const from = newWeek ? weeklyLimit : before;
    const { counted } = await db.prepare("SELECT COALESCE(SUM(amount), 0) counted FROM transactions WHERE user_id = ? AND source IN ('phone', 'gmail') AND direction = 'out' AND at > ?")
      .bind(uid, last.created_at).first();
    if (from) spent = from - balance - counted; else unknown = true;
  }
  if (unknown && await db.prepare(`${MAILED} AND direction = 'out'`).bind(uid, new Date(now - SAME).toISOString()).first()) unknown = false; // its email came first
  if (unknown) { await log('ask'); return { status: 'ask' }; } // only the person knows how much it was
  if (spent <= 0) { await log('balance'); return { status: 'balance' }; }
  const r = await db.prepare("INSERT INTO transactions (amount, direction, day, at, source, user_id) VALUES (?, 'out', ?, ?, 'balance', ?)")
    .bind(spent, toDay(now), now.toISOString(), uid).run();
  await log('payment', r.meta.last_row_id);
  return { status: 'payment', id: r.meta.last_row_id, amount: spent, direction: 'out' };
}

async function ingestGmail(request, db, uid) {
  const { messages = [], payments = [] } = await body(request);
  if (![messages, payments].every((x) => Array.isArray(x) && x.length <= 20)) bad('Send up to 20 messages.');
  const now = new Date().toISOString();
  const inserts = [];
  for (const m of messages) {
    const id = str(m?.id, 100), sent = new Date(m?.date);
    if (!id || isNaN(sent)) continue;
    const subject = str(m.subject, 200) || '(no subject)';
    const d = parseDeadlineEmail({ subject, text: str(m.text, 5000), day: toDay(sent) });
    if (!d) continue;
    inserts.push(db.prepare(`INSERT OR IGNORE INTO suggestions (gmail_id, title, sender, excerpt, link, due_day, due_time, created_at, user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, subject.replace(/^(?:(?:re|fwd?):\s*)+/i, ''), str(m.from, 120), d.excerpt, mailLink(m.link), d.day, d.time, now, uid));
  }
  const results = inserts.length ? await db.batch(inserts) : [];
  const paid = [];
  for (const m of payments) paid.push(await ingestReceipt(db, uid, m));
  return { added: results.reduce((n, r) => n + r.meta.changes, 0), payments: paid.filter(Boolean).length, fresh: paid.filter((x) => x?.fresh).map((x) => x.id) };
}

/** One of FamPay's emails. Returns null if it is no payment or is already here, or else the payment's id, and whether nobody was asked about it yet. */
async function ingestReceipt(db, uid, m) {
  const id = str(m?.id, 100), sent = new Date(m?.date), p = parsePayment(str(m?.text, 500));
  if (!id || isNaN(sent) || !p) return null;
  const ref = 'gmail:' + id, at = sent.toISOString(), around = [new Date(sent - SAME).toISOString(), new Date(+sent + SAME).toISOString()];
  if (await db.prepare('SELECT 1 FROM transactions WHERE user_id = ? AND ref = ?').bind(uid, ref).first()) return null;

  // The phone usually tells first. What it worked out, or the person filled in when asked, gives way to the amount in the email.
  const known = await db.prepare(`UPDATE transactions SET amount = ?, payee = CASE payee WHEN '' THEN ? ELSE payee END, ref = ?, source = 'gmail' WHERE id =
    (SELECT id FROM transactions t WHERE user_id = ? AND direction = ? AND COALESCE(ref, '') NOT LIKE 'gmail:%' AND at BETWEEN ? AND ? AND (amount = ? OR source = 'balance'
      OR (source = 'manual' AND EXISTS (SELECT 1 FROM captures c WHERE c.user_id = t.user_id AND c.created_at = t.at)))
      ORDER BY amount = ? DESC, ABS(julianday(at) - julianday(?)) LIMIT 1) RETURNING id`)
    .bind(p.amount, p.payee, ref, uid, p.direction, ...around, p.amount, p.amount, at).first();
  if (known) return { id: known.id };

  // "How much did you pay?" is still waiting for an answer: this is it.
  const asked = p.direction === 'out' && await db.prepare(`UPDATE captures SET status = 'payment' WHERE id =
    (SELECT id FROM captures WHERE user_id = ? AND status = 'ask' AND created_at BETWEEN ? AND ? ORDER BY ABS(julianday(created_at) - julianday(?)) LIMIT 1) RETURNING created_at`)
    .bind(uid, ...around, at).first();
  const r = await db.prepare(`INSERT INTO transactions (amount, direction, payee, day, at, source, ref, user_id)
    VALUES (?, ?, ?, ?, ?, 'gmail', ?, ?) ON CONFLICT (user_id, ref) DO NOTHING`).bind(p.amount, p.direction, p.payee, toDay(sent), asked?.created_at ?? at, ref, uid).run();
  return r.meta.changes ? { id: r.meta.last_row_id, fresh: true } : null;
}
