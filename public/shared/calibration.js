import { CONFIDENCE } from './categories.js';

/** Compares stated confidence with how often predictions came true. */
export function calibration(decisions) {
  const done = decisions.filter((d) => d.correct !== null);
  const levels = CONFIDENCE.map((level) => {
    const at = done.filter((d) => d.confidence === level);
    return { level, n: at.length, right: at.filter((d) => d.correct).length };
  }).filter((l) => l.n);
  const n = done.length;
  const right = done.filter((d) => d.correct).length;
  const expected = n ? done.reduce((s, d) => s + d.confidence, 0) / n : 0;
  const actual = n ? (right / n) * 100 : 0;
  let verdict = null; // under 10 results, any gap is mostly luck
  if (n >= 10) {
    const p = expected / 100, gap = actual - expected;
    const noise = 150 * Math.sqrt((p * (1 - p)) / n); // about 1.5 standard errors
    const side = gap < 0 ? 'over' : 'under';
    verdict = Math.abs(gap) <= 7 ? 'matched' : Math.abs(gap) > noise ? side : `maybe-${side}`;
  }
  const areas = [...new Set(done.map((d) => d.area).filter(Boolean))].map((area) => {
    const at = done.filter((d) => d.area === area);
    return { area, n: at.length, right: at.filter((d) => d.correct).length };
  }).sort((a, b) => b.n - a.n);
  return { areas, n, right, expected: Math.round(expected), actual: Math.round(actual), levels, verdict };
}
