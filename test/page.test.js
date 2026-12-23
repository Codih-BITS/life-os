import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, nameFromUrl, readHtml } from '../src/page.js';

const page = (head, body) => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const long = 'A sentence that is long enough to count as part of an article.';

test('takes the title, the description and the first paragraphs', () => {
  const { title, description } = readHtml(page(`<title>Plain</title><meta property="og:title" content="Kelly &amp; bets"><meta content='How much to "stake"' name=description>`,
    `<nav><p>${long} In the menu.</p></nav><p>Short.</p><p class="a>b">The <b>K</b>elly criterion sizes a series of bets.[1] It grows money fastest.</p><picture></picture><p>${long}`));
  assert.equal(title, 'Kelly & bets');
  assert.equal(description, `How much to "stake" The Kelly criterion sizes a series of bets. It grows money fastest. ${long}`);
});
test('leaves out code, comments and what was already said', () => {
  const { description } = readHtml(page(`<title>x</title><script>"<body><p>${long} no</p>"</script><meta name="description" content="${long}">`,
    `<!-- <p>${long} hidden</p> --><p>${long}</p><p>${'x'.repeat(200)}</p><style>p{}</style><p>Only this part is new, so only this part is added.</p><script>let a = "<p>${long} more</p>`));
  assert.equal(description, `${long} Only this part is new, so only this part is added.`);
});
test('the longer description wins, and pages without paragraphs still say something', () => {
  assert.match(readHtml(page('<meta name="description" content="Page 12"><meta property="og:description" content="What the paper found">', '')).description, /^What the paper found/);
  assert.equal(readHtml(page('<title>Old</title>', `<font>July 2009<br><br>${long} One.<br><br>${long.replace('A ', 'The ')} Two.</font>`)).description, `${long} One. ${long.replace('A ', 'The ')} Two.`);
  assert.deepEqual(readHtml(''), { title: '', description: '' });
  assert.deepEqual(readHtml('<p'), { title: '', description: '' });
});
test('is quick on a page made to be slow', () => {
  // Seconds would say more about the computer than about the code. A pattern that goes wrong takes 64 times as long for 8 times as much.
  const quickest = (text) => Math.min(...[1, 2, 3].map(() => { const start = performance.now(); readHtml(text); return performance.now() - start; }));
  for (const bad of ['<p>', '<p ', '<br ', '<a "', '<a \'"', '<meta ', '<!--', '<script', '<', '<br><br', '<nav', 'a"\'>']) {
    const [some, more] = [50000, 400000].map((size) => quickest(page('', bad.repeat(size / bad.length))));
    assert.ok(more < some * 25 + 50, `${bad}: ${some} ms, then ${more} ms`);
  }
});
test('characters', () => assert.equal(clean('a &amp;lt; b&#39;s &#x2014; &nbsp; &bogus; &#0;', 99), 'a &lt; b\'s — &bogus;'));
test('names from addresses', () => {
  assert.equal(nameFromUrl('https://stackoverflow.com/questions/11227809/why-is-a-sorted-array-faster?x=1'), 'Why is a sorted array faster (stackoverflow.com)');
  assert.equal(nameFromUrl('https://medium.com/@someone/software-2-0-a64152b37c35'), 'Software 2 0 (medium.com)');
  assert.equal(nameFromUrl('https://www.example.com/files/annual_report_final.pdf'), 'Annual report final (example.com)');
  assert.equal(nameFromUrl('https://docs.google.com/document/d/1AbCdEfGh/edit'), 'docs.google.com');
  assert.equal(nameFromUrl('https://example.com/%E0%A4%A'), 'example.com'); // not a valid address, still a name
});
