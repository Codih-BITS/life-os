// The mark of LIFE OS: the sun on its way through the day, as at the top of the first page.
import { h } from './dom.js';

export const logo = () => h('svg', { viewBox: '0 0 64 64', class: 'logo', 'aria-hidden': 'true' },
  h('rect', { width: 64, height: 64, fill: '#2a63bf' }), h('rect', { y: 37, width: 64, height: 27, fill: '#10285a' }),
  h('path', { d: 'M4 50C18 50 20 18 32 18S46 50 60 50', fill: 'none', stroke: '#fff', 'stroke-width': 4, 'stroke-linecap': 'round' }),
  h('circle', { cx: 32, cy: 18, r: 8, fill: '#ffd98a' }));
