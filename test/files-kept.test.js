import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PUBLIC = fileURLToPath(new URL('../public', import.meta.url)), read = (path) => readFileSync(PUBLIC + path, 'utf8');

test('index.html names every file the app needs to open, because sw.js keeps exactly those for having no connection', () => {
  const named = [...read('/index.html').matchAll(/(?:href|src)="(\/[^"?#]+\.\w+)"/g)].map((m) => m[1]), needed = new Set();
  const visit = (path) => {
    if (needed.has(path)) return;
    needed.add(path);
    for (const [, from] of read(path).matchAll(/^import [^;]*?'([^']+)';/gm)) visit(new URL(from, 'http://x' + path).pathname);
  };
  visit('/app.js');
  assert.ok(needed.size > 15);
  assert.deepEqual([...needed].filter((path) => !named.includes(path)), [], 'missing from index.html');
  assert.deepEqual(named.filter((path) => !existsSync(PUBLIC + path)), [], 'named, but no such file');
});
