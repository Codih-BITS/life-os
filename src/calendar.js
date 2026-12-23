// Calendars, both ways: brings in deadlines from a calendar link, and offers LIFE OS deadlines as one.
import { addDays, IST_OFFSET, toDay } from '../public/shared/dates.js';
import { HttpError } from './http.js';

const MAX_BYTES = 1_000_000, MAX_EVENTS = 200;
const plain = (s) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

/** "20261228T182900Z" as a day and time in India. Times without a zone are taken as Indian time. */
function when(value) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?$/.exec(value);
  if (!m) return null;
  const [, y, mo, d, hh, mm, , utc] = m;
  if (!hh) return { day: `${y}-${mo}-${d}`, time: null };
  const at = Date.parse(`${y}-${mo}-${d}T${hh}:${mm}:00Z`);
  if (isNaN(at)) return null;
  const local = new Date(at + (utc ? IST_OFFSET : 0)).toISOString();
  return { day: local.slice(0, 10), time: local.slice(11, 16) };
}

/** Reads the one-off events of a calendar file: [{ uid, title, day, time, link }]. */
export function readCalendar(text, from, until) {
  const events = new Map();
  // Long lines are folded: a line starting with a space continues the one before.
  for (const block of text.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1)) {
    const get = (name) => new RegExp(`^${name}(?:;[^:\\r\\n]*)?:(.*)$`, 'm').exec(block.split('END:VEVENT')[0])?.[1].trim() ?? '';
    const at = when(get('DTSTART')); // checked first: a long calendar is mostly past events
    if (!at || at.day < from || at.day > until) continue;
    const uid = get('UID').slice(0, 300), summary = plain(get('SUMMARY'));
    // Repeating events are lectures and birthdays, "opens" is not a deadline, and our own must not come back in.
    if (!uid || uid.endsWith('@life-os') || !summary || /\bopens$/i.test(summary) || get('RRULE') || get('STATUS') === 'CANCELLED') continue;
    const name = summary.replace(/\s+(?:is due|due|closes)$/i, '');
    const course = plain(get('CATEGORIES')).split(',')[0].trim();
    const title = course && !name.toLowerCase().includes(course.toLowerCase()) ? `${course}: ${name}` : name;
    const link = get('URL');
    events.set(uid, { uid, title: title.replace(/\s+/g, ' ').slice(0, 200), ...at, link: /^https:\/\//.test(link) ? link.slice(0, 500) : null });
    if (events.size === MAX_EVENTS) break;
  }
  return [...events.values()];
}

async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { Accept: 'text/calendar' } });
  if (!res.ok) { await res.body?.cancel(); throw new HttpError(400, `That site answered with an error (${res.status}).`); }
  const decoder = new TextDecoder();
  let text = '', size = 0;
  for await (const part of res.body) {
    size += part.length;
    if (size > MAX_BYTES) throw new HttpError(400, 'That calendar is too big to read.');
    text += decoder.decode(part, { stream: true });
  }
  if (!text.includes('BEGIN:VCALENDAR')) throw new HttpError(400, 'That link is not a calendar. Look for one ending in .ics, or called “iCal”.');
  return text;
}

/** Brings one calendar up to date: adds new events, moves changed ones, and removes cancelled ones. */
export async function syncFeed(env, feed, now = new Date()) {
  const db = env.DB, today = toDay(now), at = now.toISOString();
  let text;
  try { text = await download(feed.url); } catch (e) {
    const problem = e instanceof HttpError ? e.message : 'That site could not be reached.';
    await db.prepare('UPDATE feeds SET checked_at = ?, problem = ? WHERE id = ?').bind(at, problem, feed.id).run();
    throw new HttpError(400, problem);
  }
  const skip = new Set(JSON.parse(feed.skip));
  const events = readCalendar(text, addDays(today, -1), addDays(today, 200)).filter((e) => !skip.has(e.uid));
  const [saved] = await db.batch([
    db.prepare(`INSERT INTO deadlines (title, due_day, due_time, link, created_at, user_id, feed_id, feed_uid)
      SELECT value ->> 'title', value ->> 'day', value ->> 'time', value ->> 'link', ?1, ?2, ?3, value ->> 'uid' FROM json_each(?4) WHERE true
      ON CONFLICT (feed_id, feed_uid) DO UPDATE SET title = excluded.title, link = excluded.link, due_day = excluded.due_day, due_time = excluded.due_time,
        nudged = CASE WHEN due_day = excluded.due_day AND due_time IS excluded.due_time THEN nudged ELSE 0 END
      WHERE title <> excluded.title OR due_day <> excluded.due_day OR due_time IS NOT excluded.due_time`).bind(at, feed.user_id, feed.id, JSON.stringify(events)),
    // Gone from the calendar before it was due: cancelled.
    db.prepare(`DELETE FROM deadlines WHERE feed_id = ?1 AND done_at IS NULL AND due_day > ?2 AND feed_uid NOT IN (SELECT value ->> 'uid' FROM json_each(?3))`).bind(feed.id, today, JSON.stringify(events)),
    db.prepare("UPDATE feeds SET checked_at = ?, problem = '' WHERE id = ?").bind(at, feed.id),
  ]);
  return { found: events.length, changed: saved.meta.changes };
}

/** One calendar per run, the one waiting longest, so a run stays within the free plan's computing time. */
export async function syncNext(env, now) {
  const feed = await env.DB.prepare('SELECT * FROM feeds WHERE checked_at < ? ORDER BY checked_at LIMIT 1').bind(new Date(now - 3 * 3600e3).toISOString()).first();
  if (feed) await syncFeed(env, feed, now).catch((e) => console.warn('Calendar not updated:', e.message));
}

const escaped = (s) => s.replace(/[\\,;]/g, '\\$&').replace(/\r?\n/g, '\\n');
/** Lines may be at most 75 bytes, and longer ones continue after a space. Hindi letters take 3 bytes each. */
const fold = (line) => line.match(/^[ -~]*$/.test(line) ? /.{1,72}/gs : /.{1,24}/gsu).join('\r\n ');

/** This person's open deadlines, for Google Calendar and others to subscribe to. */
export async function calendarFile(db, uid, origin) {
  const { results } = await db.prepare('SELECT id, title, due_day, due_time, notes, created_at FROM deadlines WHERE user_id = ? AND done_at IS NULL ORDER BY due_day LIMIT 500').bind(uid).all();
  const compact = (iso) => iso.replace(/[-:]|\.\d+/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LIFE OS//Deadlines//EN', 'X-WR-CALNAME:LIFE OS deadlines', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H'];
  for (const d of results) {
    const start = d.due_time && new Date(Date.parse(`${d.due_day}T${d.due_time}:00Z`) - IST_OFFSET).toISOString();
    lines.push('BEGIN:VEVENT', `UID:deadline-${d.id}@life-os`, `DTSTAMP:${compact(d.created_at)}`, `SUMMARY:${escaped(d.title)}`,
      ...(start ? [`DTSTART:${compact(start)}`, 'DURATION:PT15M'] : [`DTSTART;VALUE=DATE:${compact(d.due_day)}`, `DTEND;VALUE=DATE:${compact(addDays(d.due_day, 1))}`]),
      ...(d.notes ? [`DESCRIPTION:${escaped(d.notes)}`] : []), `URL:${origin}/#deadlines`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  return new Response([...lines, 'END:VCALENDAR', ''].map((l) => l && fold(l)).join('\r\n'), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, no-store' } });
}
