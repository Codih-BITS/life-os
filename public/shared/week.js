// A look back at one week, worked out from what the app already has.
import { addDays, toDay } from './dates.js';

/** From Sunday to Tuesday, the Monday of the week that is ending or has just ended. On other days null. */
export function lookBack(today) {
  const weekday = new Date(today).getUTCDay(); // 0 is Sunday
  return weekday < 3 ? addDays(today, -weekday - 6) : null;
}

/** week: { monday, spending: [{ day, category, spent }] of that week and the one before, saved }. Amounts are in paise. */
export function summary({ week: { monday, spending, saved }, deadlines, todos, decisions, today }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)), sunday = days[6], during = (at) => !!at && days.includes(toDay(new Date(at)));
  const now = spending.filter((x) => x.day >= monday), sum = (rows) => rows.reduce((n, x) => n + x.spent, 0), checked = decisions.filter((d) => during(d.reviewed_at));
  const kinds = [...new Set(now.map((x) => x.category))].filter(Boolean).map((name) => ({ name, spent: sum(now.filter((x) => x.category === name)) })).sort((a, b) => b.spent - a.spent);
  return { sunday, days: days.map((day) => ({ day, spent: sum(now.filter((x) => x.day === day)) })), spent: sum(now), before: sum(spending) - sum(now), most: kinds[0] ?? null,
    done: [...deadlines, ...todos].filter((x) => during(x.done_at)).length, missed: deadlines.filter((d) => !d.done_at && d.due_day >= monday && d.due_day <= sunday && d.due_day < today).length,
    checked: checked.length, right: checked.filter((d) => d.correct).length, saved };
}
