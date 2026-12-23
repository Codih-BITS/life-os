// The larger pieces every page is made of. area is a class name that sets their colour: plan, money, mind, choice or quiet.
import { h } from './dom.js';
import { icon } from './icons.js';

/** A small coloured square with an icon. */
export const badge = (name) => h('span', { class: 'badge' }, icon(name));

/** The coloured panel at the top of a page, with what matters most on it. */
export const hero = (area, ...content) => h('section', { class: `hero ${area}` }, content);

/** A white panel about one thing. action, if any, sits at the right of its title. */
export const tile = (area, name, title, action, ...content) => h('section', { class: `tile ${area}` },
  h('div', { class: 'head' }, h('h2', {}, name && badge(name), title), action), content);

/** What a list says when there is nothing in it. */
export const nothing = (name, text) => h('p', { class: 'empty' }, icon(name), h('span', {}, text));

/** A button that is only an icon. Its name is there for screen readers, and shows when the mouse rests on it. */
export const iconButton = (name, label, props = {}) => h('button', { type: 'button', class: 'tool', 'aria-label': label, title: label, ...props }, icon(name));
