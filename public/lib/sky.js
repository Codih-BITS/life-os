// The opening scene: the sky as it is at this hour, with the sun on its way through the day.
import { IST_OFFSET } from '../shared/dates.js';
import { clock } from '../shared/format.js';
import { h } from './dom.js';

// [hour, high up, middle, at the horizon, ground]. In between, the colours blend.
// Text only stands on the first two and on the ground: white on them is always at least 4.5 to 1.
const NIGHT = ['#0a1029', '#17214b', '#343b78', '#070b1c'];
const SKIES = [
  [0, ...NIGHT],
  [4.5, '#0e1535', '#262e64', '#5f4d84', '#0a0f26'],
  [6.4, '#26366f', '#70568b', '#f2a57e', '#161d3f'],
  [8.5, '#1c559f', '#2f70b6', '#b9daef', '#10375f'],
  [12.5, '#17589f', '#2a73ba', '#c5e4f3', '#0d3d67'],
  [16, '#22549a', '#5571a9', '#f4d1a3', '#1a3963'],
  [18, '#2b2a64', '#894a79', '#f49464', '#191a42'],
  [19.7, '#131a45', '#353167', '#80517f', '#0c1131'],
  [21.5, ...NIGHT], [24, ...NIGHT],
];

const mix = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');

/** The time of day in India, in hours: 16.5 is half past four. */
export const hourNow = () => ((Date.now() + IST_OFFSET) / 3600000) % 24;

/** The four colours of the sky at an hour, as styles for whatever they are to be painted on. */
export function skyAt(hour) {
  const next = SKIES.findIndex(([at]) => at > hour), [from, ...a] = SKIES[next - 1], [to, ...b] = SKIES[next], t = (hour - from) / (to - from);
  return Object.fromEntries(['--high', '--middle', '--horizon', '--ground'].map((name, i) => [name, mix(a[i], b[i], t)]));
}

// How high the sun stands: on the horizon at 6 and 18, highest at noon. In percent from the top.
const height = (hour) => 50 - 41 * Math.sin((hour - 6) / 12 * Math.PI);
const curve = (from, to) => { let d = ''; for (let t = from; t < to + .25; t += .25) d += `${d ? 'L' : 'M'}${(Math.min(t, to) * 10).toFixed(1)} ${height(Math.min(t, to)).toFixed(2)}`; return d; };
const at = (hour) => ({ '--x': (hour / 24 * 100).toFixed(2), '--y': height(hour).toFixed(2) });

/** The day as a curve, with the sun where it is now and a mark for each thing due today at a set time. */
export function dayCurve(due, now = hourNow()) {
  const hours = (time) => Number(time.slice(0, 2)) + Number(time.slice(3)) / 60;
  return h('div', { class: 'scene', 'aria-hidden': 'true' },
    h('svg', { viewBox: '0 0 240 100', preserveAspectRatio: 'none' }, h('path', { class: 'past', d: curve(0, now) }), h('path', { class: 'ahead', d: curve(now, 24) })),
    [[6, '6 am'], [12, 'Noon'], [18, '6 pm']].map(([hour, name]) => h('span', { class: 'hour', style: { '--x': hour / 24 * 100 } }, name)),
    due.filter((d) => d.due_time).map((d) => h('span', { class: 'spot', style: at(hours(d.due_time)), title: `${d.title}, ${clock(d.due_time)}` })),
    h('span', { class: now > 6 && now < 18 ? 'sun' : 'sun set', style: at(now) }));
}
