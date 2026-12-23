// Light or dark. The device decides, unless someone has chosen for this device.
import { h } from './dom.js';
import { keep, kept } from './store.js';

const LOOKS = { '': 'Automatic', light: 'Light', dark: 'Dark' }, SCHEME = /\(prefers-color-scheme: (light|dark)\)/g;
let parts; // every set of styles and every colour that depends on it, with what it says for a device that decides

/** look: 'light', 'dark', or '' for whatever the device says. */
export function wear(look) {
  parts ??= [...[...(document.styleSheets[0]?.cssRules ?? [])].map((rule) => [rule.media, 'mediaText']), ...[...document.querySelectorAll('meta[media]')].map((meta) => [meta, 'media'])]
    .map(([of, name]) => [of, name, of?.[name] ?? '']).filter(([,, text]) => text.includes('color-scheme'));
  // Always true, or never.
  for (const [of, name, text] of parts) of[name] = look ? text.replace(SCHEME, (_, scheme) => (scheme === look ? '(min-width: 0px)' : '(max-width: 0px)')) : text;
  document.documentElement.style.colorScheme = look; // for what the browser draws itself, such as the calendar of a date field
  keep('look', look);
}

/** The app, drawn very small. */
const drawn = (look) => h('svg', { viewBox: '0 0 80 50', class: look }, h('path', { class: 'floor', d: 'M0 0h80v50H0z' }), h('path', { class: 'sheets', d: 'M0 0h16v50H0zM23 26h24v18H23zM53 26h21v18H53z' }),
  h('path', { class: 'panel', d: 'M23 7h51v13H23z' }), h('path', { class: 'words', d: 'M5 9h7M5 16h7M5 23h7M27 32h14M27 38h9M57 32h11M57 38h7' }));

export const lookPicker = () => h('div', { class: 'looks', role: 'radiogroup', 'aria-label': 'Light or dark' }, Object.entries(LOOKS).map(([look, name]) => h('label', {},
  h('span', { class: 'window', 'aria-hidden': 'true' }, look ? drawn(look) : [drawn('light'), drawn('dark')]),
  h('span', { class: 'pick' }, h('input', { type: 'radio', name: 'look', value: look, checked: kept('look') === look, onchange: () => wear(look) }), name))));
