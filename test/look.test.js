import test from 'node:test';
import assert from 'node:assert/strict';
import { AREAS, CATEGORIES, MEMORY_KINDS } from '../public/shared/categories.js';

// Just enough of a page to draw an icon.
globalThis.document = { getElementById: () => null, createElementNS: () => ({ setAttribute(k, v) { this[k] = v; }, append(...kids) { this.kids = kids; } }) };
const { skyAt } = await import('../public/lib/sky.js'), { icon } = await import('../public/lib/icons.js');

const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);

test('white words can be read on the sky and the ground at every hour', () => {
  for (let hour = 0; hour < 24; hour += .1) for (const part of ['--high', '--middle', '--ground']) {
    const colour = skyAt(hour)[part], contrast = 1.05 / (light(colour) + .05);
    assert.ok(contrast >= 4.5, `${part} at ${hour.toFixed(1)}: ${colour} gives ${contrast.toFixed(2)}`);
  }
});
test('everything there is to choose from has an icon of its own', () => {
  const drawn = (name) => icon(name).kids[0].d;
  for (const names of [CATEGORIES, MEMORY_KINDS, AREAS]) {
    assert.deepEqual(names.filter((name) => name !== 'Other' && drawn(name) === drawn('no such icon')), []);
    assert.equal(new Set(names.map(drawn)).size, names.length);
  }
});
