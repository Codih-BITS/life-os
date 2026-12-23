// Date understanding shared by the browser (quick add) and the Worker (Gmail).
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

export const IST_OFFSET = 330 * 60000;
export const toDay = (date) => new Date(date.getTime() + IST_OFFSET).toISOString().slice(0, 10);
export const addDays = (day, n) => {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/** The next date of something that repeats: after `day`, and not already past. */
export function nextTime(day, repeats, today) {
  const wanted = Number(day.slice(8));
  let next = day;
  do {
    if (repeats === 'week') { next = addDays(next, 7); continue; }
    const first = new Date(next.slice(0, 7) + '-01T00:00:00Z');
    first.setUTCMonth(first.getUTCMonth() + 1);
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate(); // the 31st becomes the 30th or 28th
    next = `${first.toISOString().slice(0, 7)}-${String(Math.min(wanted, last)).padStart(2, '0')}`;
  } while (next <= today);
  return next;
}

export function validDay(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s ?? '')) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

function build(y, m, d, base) {
  const pad = (n) => String(n).padStart(2, '0');
  if (y) {
    const s = `${y.length === 2 ? '20' + y : y}-${pad(m)}-${pad(d)}`;
    return validDay(s) ? s : null;
  }
  const year = Number(base.slice(0, 4));
  const s = `${year}-${pad(m)}-${pad(d)}`;
  if (validDay(s) && s >= base) return s;
  // "5 Jan" written in December means next year; "20 Nov" written in December is just past.
  const next = `${year + 1}-${pad(m)}-${pad(d)}`;
  if (validDay(next) && (!validDay(s) || daysBetween(s, base) > 60)) return next;
  return validDay(s) ? s : null;
}

const monthNo = (s) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;

const DATE_RULES = [
  [/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/i, (m, b) => build(m[1], m[2], m[3], b)],
  [/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/i, (m, b) => build(m[3], m[2], m[1], b)],
  [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?[\\s-]+${MONTH}\\b(?:,?[\\s-]*(\\d{4})\\b)?`, 'i'), (m, b) => build(m[3], monthNo(m[2]), m[1], b)],
  [new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)(?:,?\\s*(\\d{4})\\b)?`, 'i'), (m, b) => build(m[3], monthNo(m[1]), m[2], b)],
  [/\b(\d{1,2})\/(\d{1,2})\b/i, (m, b) => build(null, m[2], m[1], b)],
  [/\bday after tomorrow\b/i, (m, b) => addDays(b, 2)],
  [/\b(?:tomorrow|tmrw?)\b/i, (m, b) => addDays(b, 1)],
  [/\b(?:today|tonight)\b/i, (m, b) => b],
  [/\bin (\d{1,2}) days?\b/i, (m, b) => addDays(b, Number(m[1]))],
  [/\b(?:next |this )?(sun|mon|tues|wednes|thurs|fri|satur)day\b/i, weekday],
  [/\b(?:by|on|next|this|due) (sun|mon|tue|wed|thu|fri|sat)\b/i, weekday],
];

function weekday(m, base) {
  const want = WEEKDAYS.indexOf(m[1].slice(0, 3).toLowerCase());
  const have = new Date(base + 'T00:00:00Z').getUTCDay();
  return addDays(base, (want - have + 7) % 7 || 7);
}

function findTime(text) {
  let m = /\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?m\b\.?/i.exec(text);
  if (m) {
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (h >= 1 && h <= 12 && min < 60) {
      h = (h % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
      return { time: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`, match: m[0] };
    }
  }
  m = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(text);
  if (m) return { time: `${m[1].padStart(2, '0')}:${m[2]}`, match: m[0] };
  m = /\b(midnight|noon)\b/i.exec(text);
  if (m) return { time: m[1].toLowerCase() === 'noon' ? '12:00' : '23:59', match: m[0] };
  return null;
}

/** Finds the first date in text. Returns { day, time, rest } or null; rest is text without the date. */
export function findDate(text, base) {
  for (const [re, make] of DATE_RULES) {
    const m = re.exec(text);
    const day = m && make(m, base);
    if (!day) continue;
    let rest = text.replace(m[0], ' ');
    const t = findTime(rest);
    if (t) rest = rest.replace(t.match, ' ');
    return { day, time: t?.time ?? null, rest };
  }
  return null;
}

/** "DBMS assignment due 28 dec 5pm" -> title, day, time. "Lab record every monday" also repeats. */
export function parseQuickAdd(text, base) {
  let repeats = '';
  const says = (value, left) => () => { repeats = value; return left; };
  const plain = text.replace(/\b(?:every|each) (?=(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?\b)/i, says('week', 'next '))
    .replace(/(?<=\S\s+)(?:every week|weekly)\b/i, says('week', ' ')).replace(/(?<=\S\s+)(?:every month|monthly)\b/i, says('month', ' '));
  const found = findDate(plain, base);
  if (!found) return { title: text.trim(), day: null, time: null, repeats };
  const title = found.rest
    .replace(/\s+/g, ' ')
    .replace(/(?:\s*\b(?:due|by|on|at|before|till|until)\b[\s,.:-]*)+$/i, '')
    .replace(/^[\s,.:-]+|[\s,:-]+$/g, '');
  return { title, day: found.day, time: found.time, repeats };
}
