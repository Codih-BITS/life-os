import { daysBetween } from './dates.js';

export const rupees = (paise) => '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });
export const fmt = (day, opts) => new Date(day + 'T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', ...opts });
export const shortDay = (day) => fmt(day, { weekday: 'short', day: 'numeric', month: 'short' });
/** For things that can be years old. */
export const dateText = (day, today) => (day.slice(0, 4) === today.slice(0, 4) ? shortDay(day) : fmt(day, { day: 'numeric', month: 'short', year: 'numeric' }));
export const monthName = (m, opts = { month: 'long', year: 'numeric' }) => fmt(m + '-01', opts);
export const clock = (t) => { const [hh, mm] = t.split(':').map(Number); return `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`; };
export const moment = (iso) => new Date(iso).toLocaleString('en-IN', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
export const plural = (n, word, words = word + 's') => `${n} ${n === 1 ? word : words}`;

export function isLate(d, today) {
  if (d.due_day !== today) return d.due_day < today;
  const now = new Date(Date.now() + 330 * 60000).toISOString().slice(11, 16);
  return !!d.due_time && d.due_time < now;
}

export function dueText(d, today) {
  const n = daysBetween(today, d.due_day), late = isLate(d, today);
  const text = n < 0 ? `${plural(-n, 'day')} late` : n === 0 ? (late ? 'Late today' : 'Today') : n === 1 ? 'Tomorrow' : n < 7 ? `In ${n} days` : shortDay(d.due_day);
  return { text, tone: late ? 'late' : n <= 2 ? 'soon' : 'muted' };
}
