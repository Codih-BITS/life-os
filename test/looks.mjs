// Opens every page and pop-up at three sizes, light, dark and in high contrast, and checks accessibility and layout.
// Screenshots go to .wrangler/shots.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closed, day, few, shot, withBrowser } from './browser.mjs';
import { bookmarks, png, zip } from './samples.mjs';

const axe = readFileSync(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
/** What sticks out of a card and is cut off there, fields too narrow to type in, and short labels broken over two lines. */
const squeezed = () => {
  const seen = (what) => [...document.querySelectorAll(what)].filter((el) => el.checkVisibility()), words = document.createRange();
  const lines = (el) => new Set([...el.childNodes].filter((n) => n.nodeType === 3).flatMap((n) => { words.selectNodeContents(n); return [...words.getClientRects()].map((r) => Math.round(r.top)); })).size;
  return [
    ...seen('.side, .tile, .hero, .hero form, .tile form, dialog, .cards li.memory').filter((el) => el.scrollWidth > el.clientWidth + 1),
    ...seen('select, textarea, input:not([type=checkbox], [type=radio], [type=file])').filter((el) => el.clientWidth < 88),
    ...seen('.lineup b').filter((el, _, [first]) => Math.abs(el.offsetWidth - first.offsetWidth) > 1 || Math.abs(el.offsetWidth - el.offsetHeight) > 1),
    ...seen('button, nav a, .lineup span').filter((el) => el.textContent.length < 17 && lines(el) > 1),
  ].map((el) => el.outerHTML.slice(0, 120));
};
/** Fields and buttons whose words are too close to their background. axe leaves out those with a picture, such as the arrow of a drop-down. */
const faint = () => {
  const light = (c) => c.slice(0, 3).map((v) => (v / 255 <= .04045 ? v / 255 / 12.92 : ((v / 255 + .055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  return [...document.querySelectorAll('button, select, textarea, input:not([type=checkbox], [type=radio], [type=file])')].filter((el) => {
    const { color, backgroundColor } = getComputedStyle(el), [text, back] = [color, backgroundColor].map((c) => c.match(/[\d.]+/g).map(Number));
    if (el.disabled || !el.checkVisibility() || back[3] < 1 || !`${color}${backgroundColor}`.match(/^rgba?\(.*rgba?\(/)) return false;
    const [a, b] = [light(text), light(back)].sort((x, y) => y - x);
    return (a + .05) / (b + .05) < 4.5;
  }).map((el) => el.outerHTML.slice(0, 120));
};
const PAGES = ['overview', 'deadlines', 'todo', 'money', 'memory', 'decisions', 'connect'];
const POPUPS = [['payment', 'money', 'button:has-text("Add payment")'], ['amount', 'money', '.ask button'], ['ask', 'money', '.ask button', async (p) => { await p.click('dialog button:text-is("Ask me later")'); await p.waitForSelector('dialog:has-text("What was")'); }], ['budget', 'money', 'button:has-text("budget and limits")'], ['download', 'money', 'main button:text-is("Download")'], ['anything', 'todo', '.plus'], ['todo', 'todo', '.row'],
  ['deadline', 'deadlines', '.row:has-text("Compiler project")'], ['decision', 'decisions', 'button:has-text("New decision")', async (p) => {
    await p.getByLabel('What are you deciding?').fill('Which options pricing course to take'); await p.keyboard.press('Tab');
    await p.click('dialog details summary');
  }], ['review', 'decisions', 'button:text-is("Record")'], ['memory', 'memory', '.memory [aria-label^="Edit"]'], ['reader', 'memory', '.memory button:text-is("Read")'], ['picture', 'memory', '.shot']];
const DOT = 'UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=='; // the smallest picture there is
const VIEWS = { desktop: { viewport: { width: 1200, height: 900 } }, contrast: { viewport: { width: 1000, height: 800 }, contrast: 'more' }, 'phone-dark': { viewport: { width: 390, height: 844 }, colorScheme: 'dark' }, small: { viewport: { width: 320, height: 640 } },
  large: { viewport: { width: 390, height: 844 } }, 'large-desktop': { viewport: { width: 1920, height: 1000 } } };
const TEXT = { large: 24, 'large-desktop': 24 }; // pixels, where 16 is usual
for (const view of Object.values(VIEWS)) Object.assign(view, { reducedMotion: 'reduce', serviceWorkers: 'block' }); // colours are measured once everything stands still, and nothing is fetched twice

await withBrowser(8793, 'appearance', async ({ api, U, open, problems, college }) => {
  assert.equal((await (await fetch(U + '/ingest/payment', { method: 'POST', headers: { Authorization: 'Bearer dev-ingest-token' }, body: '₹900 left this week' })).json()).status, 'ask');
  await Promise.all([
    api('PATCH', 'settings', { budget: 500000, weeklyLimit: null }), api('POST', 'feeds', { url: college }),
    api('POST', 'transactions', { amount: 310000, category: 'Travel', note: 'Train home', direction: 'out', day: day(-40), payee: '' }),
    ...[[2, 'Netflix', 19900, 'Subscriptions'], [31, 'Phone recharge for me and the one that my grandmother uses at home, which has to be paid on time every month because otherwise nobody can reach anyone', 29900, 'Other']].flatMap(([ago, note, amount, category]) =>
      [0, 30, 60].map((n) => api('POST', 'transactions', { amount, category, note, direction: 'out', day: day(-ago - n), payee: '' }))),
    api('POST', 'memories/import', { items: [{ url: 'https://ml.example/attention', title: 'Attention illustrated', tag: 'machine-learning', added: 1700000004000 }] }),
    api('POST', 'memories', { title: 'Hostel notice', text: '#hostel', picture: { width: 900, height: 2000, small: DOT, full: DOT } }),
    api('POST', 'memories', { title: 'DBMS unit 3', text: '#dbms', unit: 'page', opening: 'Normalisation removes duplicate data.', count: 2 }).then(({ id }) =>
      api('POST', `parts/${id}`, { from: 0, parts: [1, 2].map((page) => ({ page, last: page, text: 'Normalisation removes duplicate data. ' + 'More about tables and keys. '.repeat(60) })) })),
  ]);
  const look = async (view, visit) => {
    const p = await open('overview', VIEWS[view]);
    if (TEXT[view]) await (await p.context().newCDPSession(p)).send('Page.setFontSizes', { fontSizes: { standard: TEXT[view], fixed: Math.round(TEXT[view] * .8) } });
    // The look back at the week only shows from Sunday to Tuesday.
    const week = { monday: day(-7), saved: 4, spending: [[-9, 'Food', 41000], [-7, 'Food', 12000], [-6, 'Travel', 30000], [-4, 'Food', 8000], [-1, null, 4500]].map(([n, category, spent]) => ({ day: day(n), category, spent })) };
    await p.route('**/api/state', async (route) => { const response = await route.fetch(); await route.fulfill({ response, json: { ...await response.json(), week } }); });
    await p.evaluate(() => localStorage.removeItem('news')); await p.reload(); await p.waitForSelector('nav');
    await visit(p, async (name) => {
      await p.evaluate(axe);
      const { violations } = await p.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }));
      for (const v of violations) problems.push(`A11Y ${view} ${name}: ${v.id} (${v.nodes.length}) ${v.nodes[0].html.slice(0, 140)}`);
      for (const el of await p.evaluate(faint)) problems.push(`HARD TO READ ${view} ${name}: ${el}`);
      for (const el of await p.evaluate(squeezed)) problems.push(`SQUEEZED ${view} ${name}: ${el}`);
      const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (wide > 0) problems.push(`LAYOUT ${view} ${name}: ${wide}px too wide`);
      await p.screenshot({ path: shot(`${view}-${name}`), fullPage: !name.startsWith('dialog') });
    });
  };
  const goTo = async (p, page) => {
    await p.goto(`${U}/#${page}`);
    await p.waitForFunction((n) => location.hash === '#' + n && document.querySelector('nav a[aria-current], .connect[aria-current]')?.hash === '#' + n, page);
    await p.waitForLoadState('networkidle');
  };
  const pages = async (p, check) => {
    for (const page of PAGES) {
      await goTo(p, page);
      await check(page);
      if (page === 'memory') {
        await p.fill('input[type=search]', 'What does normalisation remove?'); await p.keyboard.press('Enter'); await p.waitForSelector('.answer .cite'); await p.waitForLoadState('networkidle');
        await check('answer');
        await p.fill('input[type=search]', ''); await p.keyboard.press('Enter'); await p.waitForSelector('h2:text-is("Saved")');
      }
      if (page === 'connect' || page === 'memory') { await p.evaluate(() => { document.querySelector('.saver')?.classList.add('used'); document.querySelectorAll('details').forEach((d) => { d.open = true; }); }); await check(page + '-open'); }
    }
    await p.context().clearCookies(); await p.reload(); await p.waitForSelector('.login input');
    await check('login');
  };
  const popups = async (p, check) => {
    await goTo(p, 'memory');
    const chat = Buffer.from('23/12/25, 9:41 pm - Asha: https://a.example\n23/12/25, 9:42 pm - Ravi: thanks');
    for (const [name, buffer, button] of [['import', bookmarks, 'Import'], ['zip', zip({ 'Unit 1 with a fairly long name for a file of slides.txt': 'Keys', 'Unit 2.txt': 'Joins' }), 'Add'], ['chat', chat, 'Save'], ['document', Buffer.from('Paging and segmentation'), 'Add'], ['new-picture', png(90, 160, [205, 215, 245]), 'Save']]) {
      await p.setInputFiles('input[aria-label="Add files"]', { name: 'file.txt', mimeType: '', buffer });
      await p.waitForSelector(`dialog button:text-is("${button}")`);
      await check('dialog-' + name); await p.keyboard.press('Escape'); await closed(p);
    }
    p.on('dialog', (d) => d.accept()); // leaving a form with something typed in it
    for (const [name, page, button, then] of POPUPS) {
      await goTo(p, page);
      await p.locator(button).first().click(); await p.waitForSelector('dialog[open]');
      await then?.(p);
      await check('dialog-' + name);
      await p.keyboard.press('Escape'); await closed(p);
    }
  };
  const results = await few(Object.keys(VIEWS).filter((view) => process.argv.length < 3 || process.argv.includes(view)).flatMap((view) => [() => look(view, pages), () => view !== 'contrast' && look(view, popups)]), 4);
  for (const r of results) if (r.status === 'rejected') problems.push(r.reason.message.split('\n').slice(0, 5).join(' '));
});
