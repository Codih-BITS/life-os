// Uses every feature in a real browser, side by side.
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { closed, day, few, shot, withBrowser } from './browser.mjs';
import { unzip } from '../public/lib/files.js';
import { zipOf } from '../public/lib/zip.js';
import { bookmarks, docx, pdf, png, pptx, takeout, xlsx, zip } from './samples.mjs';

await withBrowser(8792, 'feature', async ({ api, U, open: openPage, problems, college }) => {
  // Everything here is one account, so only the check about links lets its page read new ones.
  const READ = '**/api/memories/index';
  const running = new AsyncLocalStorage(), pages = {}; // which pages belong to which check, to say what was on screen when one fails
  const INSTALLED = { serviceWorkers: 'allow' }; // only where it matters, because the copy for use without a connection loads everything twice
  const open = async (hash, options) => { const p = await openPage(hash, { serviceWorkers: 'block', ...options }); (pages[running.getStore()] ??= []).push(p); await p.route(READ, (route) => route.fulfill({ json: { left: 0 } })); return p; };
  /** What "Download my data" gives. Once there are pictures, it is a zip with those too. */
  const download = async (p) => {
    await p.click('.connect'); const [saved] = await Promise.all([p.waitForEvent('download'), p.click('button:text-is("Download my data")')]), bytes = readFileSync(await saved.path());
    if (saved.suggestedFilename() === 'life-os-data.json') return JSON.parse(bytes.toString());
    const inside = await unzip(new Blob([bytes]));
    return { ...JSON.parse(await inside.find((f) => f.name === 'life-os-data.json').text()), pictures: inside.map((f) => f.name).filter((name) => name.startsWith('pictures/')) };
  };
  let finishMoney;
  const moneyDone = new Promise((done) => { finishMoney = done; });
  const features = {
    async deadlines() {
      const p = await open('deadlines');
      await p.fill('input[aria-label="New deadline"]', 'Maths tutorial in 3 days 9am');
      await p.waitForSelector('text=Maths tutorial, due');
      await p.keyboard.press('Enter');
      const item = p.locator('li:has-text("Maths tutorial")');
      await item.waitFor();
      // ticking by keyboard keeps your place, and can be undone
      await item.locator('input').focus();
      await p.keyboard.press('Space');
      await p.waitForSelector('#toast:has-text("Undo")');
      await item.first().waitFor({ state: 'hidden' });
      await p.click('#toast button');
      await item.waitFor();
      const found = p.locator('section:has(h2:text-is("Found for you")) li:has-text("Internship form")');
      await found.locator('button:text-is("Review")').click();
      await p.click('dialog button:has-text("Add deadline")'); await closed(p);
      await found.waitFor({ state: 'detached' });
      await p.waitForSelector('li:has-text("Internship form")');
      // no date: the form opens instead of guessing
      await p.fill('input[aria-label="New deadline"]', 'Something vague'); await p.keyboard.press('Enter');
      await p.waitForSelector('dialog[open]');
      assert.equal(await p.inputValue('dialog input >> nth=0'), 'Something vague');
      await p.keyboard.press('Escape'); await closed(p);
    },
    async todos() {
      const p = await open('todo');
      await p.fill('#todo-input', 'Water plants'); await p.keyboard.press('Enter');
      const item = p.locator('li:has-text("Water plants")');
      await item.waitFor();
      assert.equal(await p.evaluate(() => document.activeElement.id), 'todo-input', 'ready for the next one');
      await item.locator('.star').click();
      await item.locator('.star[aria-pressed=true]').waitFor();
      assert.match(await p.evaluate(() => document.activeElement.getAttribute('aria-label') ?? ''), /Water plants/, 'focus survives a redraw');
      await item.locator('.row').click();
      await p.fill('dialog input >> nth=0', 'Water the plants'); await p.keyboard.press('Enter'); await closed(p);
      await p.locator('li:has-text("Water the plants") .row').click();
      p.once('dialog', (d) => d.accept());
      await p.click('dialog button:has-text("Delete")'); await closed(p);
      await p.waitForFunction(() => !document.querySelector('main').textContent.includes('Water the plants'));
      // something with a date belongs with the deadlines, noticed while typing or added later
      await p.fill('#todo-input', 'Return lab coat tomorrow'); await p.click('button:has-text("Add as a deadline for")');
      await p.waitForSelector('#toast:has-text("Deadline added")');
      await p.fill('#todo-input', 'Renew bus pass'); await p.keyboard.press('Enter');
      await p.locator('li:has-text("Renew bus pass") .row').click();
      await p.getByLabel('Due date (optional)').fill(day(6)); await p.click('dialog button:text-is("Save")'); await closed(p);
      await p.waitForSelector('#toast:has-text("Moved to your deadlines")');
      const { deadlines, todos } = await api('GET', 'state');
      assert.deepEqual(deadlines.filter((d) => /lab coat|bus pass/.test(d.title)).map((d) => [d.title, d.due_day]).sort(), [['Renew bus pass', day(6)], ['Return lab coat', day(1)]]);
      assert.ok(!todos.some((t) => /lab coat|bus pass/.test(t.title)));
    },
    async typing() {
      const p = await open('todo'), box = p.locator('#todo-input');
      // the next one can be typed while the last is still being saved, and comes through a redraw with its cursor
      await p.route('**/api/todos', async (route) => { await new Promise((r) => setTimeout(r, 700)); await route.continue(); });
      await box.fill('Sharpen pencils'); await p.keyboard.press('Enter'); await p.keyboard.type('Buy red ink'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft');
      await p.locator('li:has-text("Sharpen pencils")').waitFor();
      assert.deepEqual(await box.evaluate((el) => [el.value, el === document.activeElement]), ['Buy red ink', true]);
      // ticking something else does not lose it either
      await p.locator('li:has-text("Sharpen pencils") input').click(); await p.waitForFunction(() => ![...document.querySelectorAll('main ul.list')][0]?.textContent.includes('Sharpen pencils'));
      assert.equal(await box.inputValue(), 'Buy red ink');
      await box.press('Enter'); await p.locator('li:has-text("Buy red ink")').waitFor(); assert.equal(await box.inputValue(), '');
      // if saving fails, it comes back
      await p.unroute('**/api/todos'); await p.route('**/api/todos', (route) => route.fulfill({ status: 400, json: { error: 'Not today.' } }));
      await box.fill('Never saved'); await p.keyboard.press('Enter'); await p.waitForSelector('#toast:has-text("Not today.")'); assert.equal(await box.inputValue(), 'Never saved');
      // what changes elsewhere shows up once nobody is typing
      const q = await open('decisions'), comeBack = () => q.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await q.getByLabel('What do you predict?').fill('Half a thought'); await api('POST', 'decisions', { prediction: 'Made on the phone', confidence: 80, review_day: day(9) });
      await comeBack(); await q.waitForTimeout(1200); assert.equal(await q.locator('main :text("Made on the phone")').count(), 0, 'not under your fingers');
      await q.getByLabel('What do you predict?').blur(); await q.locator('main :text("Made on the phone")').first().waitFor();
      assert.equal(await q.getByLabel('What do you predict?').inputValue(), 'Half a thought');
      const { decisions } = await api('GET', 'state'); await api('DELETE', 'decisions/' + decisions.find((d) => d.prediction === 'Made on the phone').id);
    },
    async money() {
      const p = await open('ask');
      await p.waitForSelector('dialog:has-text("What was ₹120 for?")');
      await p.fill('dialog input', 'Snacks'); await p.click('dialog button:text-is("Food")'); await closed(p);
      await p.click('nav a:text-is("Money")');
      await p.waitForSelector('li:has-text("Snacks")');
      await p.click('button:has-text("Add payment")');
      await p.fill('dialog input[type=number]', '49.50'); await p.keyboard.press('Enter'); await closed(p);
      await p.waitForSelector('.ask:has-text("What was ₹49.50 for?")');
      const saved = (await api('GET', 'state')).transactions.find((t) => t.amount === 4950);
      await api('DELETE', 'transactions/' + saved.id);
      await p.click('[aria-label="Previous month"]');
      await p.waitForTimeout(400);
      await p.click('[aria-label="Next month"]');
      await p.waitForSelector('li:has-text("Snacks")');
      // the year: a bar for each month, which opens it
      const lastMonth = new Date(Date.parse(day(0).slice(0, 8) + '01') - 864e5).toISOString().slice(0, 10);
      await api('POST', 'transactions', { amount: 90000, category: 'Travel', note: 'Train home', direction: 'out', day: lastMonth, payee: '' });
      await p.reload(); await p.click('.year button >> nth=10');
      await p.waitForSelector('li:has-text("Train home")'); await p.waitForSelector('.year button[aria-current]:nth-child(11)');
      // as a spreadsheet: the month on screen, or everything
      const sheet = async (button) => {
        await p.click('main button:text-is("Download")');
        const [file] = await Promise.all([p.waitForEvent('download'), p.click(`dialog button:text-is("${button}")`)]); await closed(p);
        return [file.suggestedFilename(), readFileSync(await file.path(), 'utf8')];
      };
      const month = new Date(lastMonth).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      const [name, one] = await sheet(month); assert.equal(name, `life-os-payments-${lastMonth.slice(0, 7)}.csv`);
      assert.ok(one.includes(`${lastMonth},Spent,900.00,Travel,,Train home\r\n`)); assert.ok(!one.includes('Snacks'));
      const [, all] = await sheet('All payments'); assert.match(all, /,Spent,900\.00,Travel,,Train home\r\n[^]*,Spent,120\.00,Food,[^\n]*,Snacks\r\n/);
      // the first payment ever: FamPay only says what is left, so the person fills in the amount
      const left = (n) => fetch(U + '/ingest/payment', { method: 'POST', headers: { Authorization: 'Bearer dev-ingest-token' }, body: `₹${n} left this week\nJust saying` }).then((r) => r.json());
      assert.equal((await left(800)).status, 'ask');
      await p.goto(U + '/#ask'); await p.waitForSelector('dialog:has-text("How much did you pay?")');
      await p.click('dialog button:text-is("Travel")'); await p.waitForTimeout(300);
      assert.ok(await p.locator('dialog[open]').isVisible(), 'not without an amount');
      await p.fill('dialog input[type=number]', '65.50'); await p.getByLabel('Note (optional)').fill('Auto to campus'); await p.click('dialog button:text-is("Travel")'); await closed(p);
      const auto = (await api('GET', 'state')).transactions.find((t) => t.note === 'Auto to campus'); assert.deepEqual([auto.amount, auto.category, auto.direction], [6550, 'Travel', 'out']);
      assert.equal((await left(770)).amount, 3000, 'the next one is worked out');
      await p.goto(U + '/#ask'); await p.waitForSelector('dialog:has-text("What was ₹30 for?")'); await p.click('dialog button:text-is("Food")'); await closed(p);
      assert.equal((await left(1000)).status, 'ask', 'a new week, and no limit set');
      await p.goto(U + '/#ask'); await p.waitForSelector('dialog:has-text("How much did you pay?")'); await p.click('dialog button:text-is("It wasn’t a payment")'); await closed(p);
      assert.deepEqual((await api('GET', 'state')).unknown, []);
      finishMoney();
    },
    async memory() {
      const p = await open('memory');
      await p.waitForSelector('li:has-text("debounce")');
      await p.fill('textarea', 'Mess menu: paneer on Fridays #hostel');
      await p.click('main button:text-is("Save")');
      await p.waitForSelector('li:has-text("Mess menu")');
      await p.click('.chip:text-is("#hostel")');
      await p.waitForFunction(() => document.querySelectorAll('.memory').length === 2);
      await p.click('.chip:text-is("#hostel")');
      await p.click('.chip:text-is("Code")');
      await p.waitForFunction(() => document.querySelectorAll('.memory').length === 1);
      await p.click('.chip:text-is("Code")');
      await p.fill('input[type=search]', 'how does options pricing work'); await p.keyboard.press('Enter');
      await p.waitForSelector('h2:has-text("match")');
      assert.match(await p.locator('.memory >> nth=0').textContent(), /Black-Scholes/);
      assert.ok(await p.locator('mark').count());
      await p.locator('.memory [aria-label^="Copy"]').first().click(); await p.waitForSelector('#toast.show:has-text("Copied")');
      await p.fill('input[type=search]', 'zzqqxx'); await p.keyboard.press('Enter');
      await p.waitForSelector('h2:has-text("No matches")');
      // Something is pinned while the full search is still under way. Its answer, already out of date, must not undo that.
      let answer; const slow = new Promise((r) => { answer = r; });
      await p.route(/q=startup&kind=&tag=$/, async (route) => { const old = await route.fetch(); await slow; await route.fulfill({ response: old }); });
      await p.fill('input[type=search]', 'startup'); await p.keyboard.press('Enter');
      await p.waitForFunction(() => document.querySelectorAll('.memory').length === 1);
      await p.click('.memory .star'); await p.waitForSelector('.memory .star[aria-pressed=true]');
      answer(); await p.waitForSelector('h2:text-is("1 match")');
      assert.equal(await p.getAttribute('.memory .star', 'aria-pressed'), 'true');
      await p.fill('input[type=search]', ''); await p.keyboard.press('Enter');
      await p.reload(); await p.waitForSelector('.memory:first-child:has-text("Startup idea")'); // pinned first, as soon as the server's answer replaces the list kept on this device
      await p.locator('.memory:has-text("Mess menu") [aria-label^="Edit"]').click();
      await p.fill('dialog input', 'Mess menu for the week'); await p.click('dialog button:text-is("Save")'); await closed(p);
      await p.waitForSelector('.memory:has-text("Mess menu for the week")');
      // the overview's search box leads here
      await p.click('nav a:text-is("Today")');
      await p.fill('main .anything input', 'wifi'); await p.waitForSelector('.chip.primary:text-is("Search")'); await p.keyboard.press('Enter');
      await p.waitForSelector('.memory:has-text("LAN office")');
      // a search also looks outside Memory
      await p.fill('input[type=search]', 'books'); await p.keyboard.press('Enter');
      await p.waitForSelector('h3:text-is("Payments") + ul:has-text("Books")');
      await p.waitForSelector('h3:text-is("Deadlines") + ul:has-text("Return library books")');
    },
    async peeking() {
      const p = await open('memory'), asked = []; p.on('request', (r) => { if (r.url().includes('/api/memories?q=')) asked.push(new URL(r.url()).searchParams); });
      await p.locator('input[type=search]').pressSequentially('black-sch', { delay: 30 }); // no Enter
      await p.waitForSelector('h2:text-is("1 match so far")'); await p.waitForSelector('.memory mark'); await p.waitForSelector('main :text("Press Search to look by meaning too")');
      assert.deepEqual(asked.map((x) => [x.get('q'), x.get('quick')]), [['black-sch', '1']], 'once, after a pause');
      await p.keyboard.press('Enter'); await p.waitForSelector('h2:text-is("1 match")');
      assert.equal(asked.filter((x) => x.get('quick')).length, 1, 'the words are not looked for twice');
      await p.fill('input[type=search]', 'zzqqxx'); await p.waitForSelector('h2:text-is("Nothing with these words")');
      await p.fill('input[type=search]', 'black-sch'); await p.waitForSelector('h2:text-is("1 match")');
      await p.fill('input[type=search]', ''); await p.waitForSelector('h2:text-is("Saved")');
    },
    async searching() {
      const p = await open('memory');
      await p.waitForSelector('.memory');
      let same; await p.route('**/api/state', async (route) => route.fulfill({ json: same ??= await (await route.fetch()).json() })); // as if nothing else changes meanwhile
      await p.reload(); await p.waitForSelector('.memory');
      const { results: [wifi] } = await api('GET', 'memories?q=wifi');
      // What has the words is on screen while the full search still waits for the AI, and stays where it is.
      let answer; const slow = new Promise((r) => { answer = r; });
      const full = /memories\?q=debounce&kind=&tag=$/;
      await p.route(full, async (route) => {
        await slow; const found = await (await route.fetch()).json();
        await route.fulfill({ json: { ...found, smart: true, results: [...found.results, wifi] } }).catch(() => { /* asked a second time, and this test has moved on */ });
      });
      await p.fill('input[type=search]', 'debounce'); await p.keyboard.press('Enter');
      await p.waitForFunction(() => document.querySelectorAll('.memory').length === 1);
      assert.equal(await p.textContent('h2 >> nth=0'), 'Searching…');
      await p.focus('.memory .star'); answer();
      await p.waitForSelector('h2:text-is("2 matches")');
      assert.match(await p.locator('.memory >> nth=0').textContent(), /debounce/);
      assert.match(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), /^Pin const debounce/, 'your place is kept');
      // Coming back to it later shows the same list at once, even if the server takes long.
      const before = { requests: 0 };
      await p.unroute(full); await p.route(/api\/memories\?/, () => { before.requests++; }); // never answered
      await p.evaluate(() => { document.querySelector('main').dataset.old = 'yes'; document.dispatchEvent(new Event('visibilitychange')); });
      await p.waitForFunction(() => !document.querySelector('main[data-old]'));
      assert.deepEqual(await p.evaluate(() => [document.querySelectorAll('.memory').length, document.querySelector('section h2').textContent, document.querySelector('input[type=search]').value]), [2, '2 matches', 'debounce']);
      assert.ok(before.requests > 0, 'and asks whether it changed');
      // Words not searched for yet are not wiped by coming back.
      await p.fill('input[type=search]', 'debounce in j');
      await p.evaluate(() => { document.activeElement.blur(); document.dispatchEvent(new Event('visibilitychange')); }); await p.waitForTimeout(500);
      assert.equal(await p.inputValue('input[type=search]'), 'debounce in j');
      await p.unrouteAll({ behavior: 'ignoreErrors' });
      // What was saved elsewhere is there when you come back.
      await p.route('**/api/state', (route) => route.fulfill({ json: same })); await p.fill('input[type=search]', ''); await p.waitForSelector('h2:text-is("Saved")');
      const { id } = await api('POST', 'memories', { text: 'Saved on the phone meanwhile' });
      await p.evaluate(() => { document.activeElement.blur(); document.dispatchEvent(new Event('visibilitychange')); });
      await p.waitForSelector('.memory:has-text("Saved on the phone meanwhile")'); await api('DELETE', 'memories/' + id);
      await p.unrouteAll({ behavior: 'ignoreErrors' });
    },
    async loggingOut() {
      const p = await open('memory', INSTALLED);
      await p.fill('input[type=search]', 'wifi'); await p.keyboard.press('Enter');
      await p.waitForSelector('h2:text-is("1 match")');
      await p.click('.connect'); await p.click('button:text-is("Log out")');
      await p.waitForSelector('input[type=password]');
      assert.deepEqual(await p.evaluate(async () => [await caches.has('data'), ...Object.keys(localStorage).filter((key) => !['look', 'news'].includes(key))]), [false], 'how the app looks is all that stays');
      await p.fill('input[type=password]', 'dev-password'); await p.keyboard.press('Enter'); await p.waitForSelector('nav');
      await p.click('nav a:text-is("Memory")'); await p.waitForSelector('.memory');
      assert.equal(await p.inputValue('input[type=search]'), '', 'the next person finds nothing of the last one');
    },
    async links() {
      const p = await open('memory'), site = college.replace('college.ics', '');
      await p.unroute(READ); await p.route(READ, async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); }); // pages take a moment to be read
      await p.fill('textarea', `${site}birds.html`); await p.click('main button:text-is("Save")');
      await p.waitForSelector('.memory a:text-is("localhost")'); // there at once, and named properly once the page has been read
      const item = p.locator('.memory:has(a:text-is("Notes from birds html"))');
      await item.waitFor();
      assert.match(await item.textContent(), /localhost ·.*Kingfishers dive/s);
      // found by what the page says
      await p.fill('input[type=search]', 'kingfishers diving'); await p.keyboard.press('Enter');
      await p.waitForSelector('.memory mark:text-is("Kingfishers")');
      // imported links are read afterwards, in the background
      await api('POST', 'memories/import', { items: [{ url: `${site}imported.html`, title: 'Untitled', tag: '', added: 0 }] });
      for (let i = 0; i < 20 && (await api('POST', 'memories/index', {})).left; i++);
      const { results } = await api('GET', 'memories?q=kingfishers');
      assert.deepEqual(results.map((m) => m.title).sort(), ['Notes from birds html', 'Untitled'], 'its own title is kept');
      // a site that says nothing is named after its address
      await p.fill('textarea', 'https://localhost:1/why-the-sky-is-blue'); await p.click('main button:text-is("Save")');
      await p.waitForSelector('.memory:has-text("Why the sky is blue (localhost)")');
    },
    async anything() {
      const p = await open('overview');
      const type = (text) => p.fill('main .anything input', text), first = (label) => p.waitForSelector(`main .chip.primary:text-is("${label}")`);
      await type('Tutorial every friday 9am'); await p.waitForSelector('main .chip.primary:has-text(", 9:00 am, then every week")');
      await p.keyboard.press('Enter'); await p.waitForSelector('#toast:has-text("Deadline added")');
      await p.waitForSelector('.lineup button[title*="Tutorial"]'); // the list below it only has room for five
      assert.equal(await p.inputValue('main .anything input'), '');
      assert.equal(await p.evaluate(() => document.activeElement.dataset.key), 'quick', 'ready for the next one');
      await type('buy a stapler'); await first('Add to-do'); await p.click('main .chip:text-is("Save to Memory")'); // choosing another
      await p.waitForSelector('#toast:has-text("Saved to Memory")');
      await p.click('nav a:text-is("Deadlines")'); await p.waitForSelector('li:has-text("Tutorial"):has-text("Every week")');
      // from any page, with the keyboard
      await p.click('nav a:text-is("Decisions")'); await p.keyboard.press('Control+k');
      await p.waitForSelector('dialog .anything');
      assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Add or find anything');
      await p.keyboard.type('stapler'); await p.keyboard.press('Enter'); await closed(p);
      await p.waitForSelector('.memory:has-text("buy a stapler")');
      await p.click('.plus'); await p.waitForSelector('dialog .anything');
      await p.keyboard.type('half a thou'); await p.keyboard.press('Escape'); await closed(p); // no question asked, and nothing lost
      await p.click('.plus'); assert.equal(await p.inputValue('dialog .anything input'), 'half a thou');
    },
    async budget() {
      await moneyDone;
      const p = await open('money');
      await p.click('button:text-is("Set a budget")');
      await p.fill('dialog input >> nth=0', '5000'); await p.click('dialog button:text-is("Save")'); await closed(p);
      await p.waitForSelector('.budget:has-text("left of ₹5,000")');
      await p.click('nav a:text-is("Today")'); await p.waitForSelector('.budget:has-text("₹5,000")');
    },
    async regular() {
      await moneyDone; // because of the payments this adds
      const pay = (n, amount, more) => api('POST', 'transactions', { amount, direction: 'out', day: day(-n), payee: '', note: '', category: 'Subscriptions', ...more });
      // FamPay does not say who was paid. Then a note tells what it is, and without one, the category and the price.
      await Promise.all([3, 33, 64].flatMap((n) => [pay(n, 19900, { note: 'Netflix' }), pay(n + 2, 5900), pay(n - 1, 30000, { category: 'Food' })]));
      const p = await open('money'), tile = p.locator('.tile:has(h2:text-is("Regular payments"))'); await tile.waitFor();
      assert.match(await tile.textContent(), /About ₹258 a month.*SubscriptionNext around .*₹59.*NetflixNext around .*₹199/);
      assert.equal(await tile.locator('li').count(), 2, 'nothing without a name, unless it is a subscription');
    },
    async calendars() {
      const p = await open('connect');
      await p.fill('input[aria-label="Calendar link"]', 'https://localhost:1/nothing.ics'); await p.click('form button:text-is("Add")');
      await p.waitForSelector('.error:has-text("could not be reached")');
      await p.fill('input[aria-label="Calendar link"]', college); await p.click('form button:text-is("Add")');
      await p.waitForSelector('#toast:has-text("1 deadline found")');
      await p.waitForSelector('li:has-text("localhost"):has-text("Checked")');
      await p.click('nav a:text-is("Deadlines")');
      await p.click('li .row:has-text("CS F363: Compiler project")');
      await p.waitForSelector('dialog:has-text("From your connected calendar")');
    },
    async pdfs() {
      const p = await open('memory');
      const pick = (files) => p.setInputFiles('input[aria-label="Add files"]', files);
      const file = (name, buffer) => ({ name, mimeType: 'application/pdf', buffer });
      const long = Array.from({ length: 60 }, (_, i) => `Page filler line ${i} about nothing in particular`);
      const notes = file('dbms_unit-3 notes.pdf', pdf([['Normalisation removes duplicate data from tables', ...long], [...long, 'Boyce-Codd normal form is stricter than the third'], ['The end']]));
      await pick(notes);
      await p.waitForSelector('dialog:has-text("Add this file")');
      assert.equal(await p.inputValue('dialog input >> nth=0'), 'dbms unit-3 notes');
      await p.fill('dialog input >> nth=1', 'dbms, Unit 3');
      await p.click('dialog button:text-is("Add")'); await closed(p);
      await p.waitForSelector('.memory:has-text("dbms unit-3 notes")');
      await p.waitForSelector('.chip:text-is("#dbms")');
      // found by words deep inside, with the page they are on
      await p.fill('input[type=search]', 'boyce'); await p.keyboard.press('Enter');
      await p.waitForSelector('.memory mark:text-is("Boyce")');
      await p.click('.memory button:text-is("Page 2")');
      await p.waitForSelector('dialog p:text-is("Page 2")'); await p.waitForSelector('dialog .here mark:text-is("Boyce")');
      await p.keyboard.press('Tab'); await p.locator('dialog button:text-is("Next")').press('Enter');
      await p.waitForSelector('dialog .reading:has-text("The end")');
      assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Previous', 'at the end there is only one way to go');
      await p.click('dialog button:text-is("Copy")'); assert.equal(await p.evaluate(() => navigator.clipboard.readText()), 'The end');
      await p.click('dialog button:text-is("Close")'); await closed(p);
      // its tags and title can be changed, and everything is in the download
      await p.locator('.memory:has-text("dbms unit-3") [aria-label^="Edit"]').click();
      assert.equal(await p.inputValue('dialog textarea'), '#dbms #unit');
      await p.fill('dialog textarea', 'Exam on the 5th #dbms #midsem'); await p.click('dialog button:text-is("Save")'); await closed(p);
      await p.waitForSelector('.memory:has-text("dbms unit-3"):has-text("#midsem")');
      await pick(notes); await p.click('dialog button:text-is("Add")'); await p.waitForSelector('dialog .error:has-text("already added")');
      p.once('dialog', (d) => d.accept()); await p.keyboard.press('Escape'); await closed(p);
      const all = (await download(p)).memories.find((m) => m.title === 'dbms unit-3 notes');
      assert.match(all.parts.map((x) => x.text).join(' '), /^Normalisation removes.*Boyce-Codd.*The end$/s);
      await p.click('nav a:text-is("Memory")');
      // several at once, one of them with no words in it
      await pick([file('a.pdf', pdf([['Cumulative frequency and quartiles explained']], 'Statistics week one')), file('scan.pdf', pdf([[]])), file('broken.pdf', Buffer.from('\0 not a pdf'))]);
      await p.waitForSelector('dialog:has-text("1 of 3 files added")');
      assert.match(await p.textContent('dialog'), /scan\.pdf: .*pictures.*broken\.pdf: .*no words/s);
      await p.click('dialog button:text-is("Close")'); await closed(p);
      await p.fill('input[type=search]', 'quartiles'); await p.keyboard.press('Enter');
      await p.waitForSelector('.memory:has-text("Statistics week one")');
    },
    async week() {
      const p = await open('todo'), monday = day(-6), spending = [{ day: day(-9), category: 'Food', spent: 90000 }, { day: monday, category: 'Food', spent: 20000 }, { day: day(-2), category: 'Fun', spent: 10000 }];
      await p.route('**/api/state', async (route) => { const response = await route.fetch(); await route.fulfill({ response, json: { ...await response.json(), week: { monday, spending, saved: 2 } } }); });
      await p.reload(); await p.click('nav a:text-is("Today")');
      const tile = p.locator('.tile:has(h2:text-is("Your week"))'); await tile.waitFor();
      assert.match(await tile.textContent(), /₹300.*₹600 less than the week before · ₹200 on Food.*of \d+ predictions came true.*2 things saved/s);
      assert.equal(await tile.locator('.week li').count(), 7);
    },
    async news() {
      const p = await open('overview'), news = p.locator('section:has(h2:text-is("New in LIFE OS"))');
      assert.equal(await news.count(), 0, 'not for someone who has just arrived');
      await p.evaluate(() => localStorage.removeItem('news')); await p.reload();
      await news.locator('li:has-text("Ask your Memory") button').click(); await p.waitForSelector('h1:text-is("Memory")');
      await p.click('nav a:text-is("Today")'); await news.locator('button:text-is("Got it")').click(); await news.waitFor({ state: 'detached' });
      await p.reload(); await p.waitForSelector('.hero .scene'); assert.equal(await news.count(), 0, 'once is enough');
    },
    async look() {
      const p = await open('connect'), paper = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor), choose = (name) => p.click(`.looks label:has-text("${name}")`);
      const light = await paper();
      await choose('Dark'); const dark = await paper(); assert.notEqual(dark, light);
      await p.reload(); await p.waitForSelector('.looks'); assert.equal(await paper(), dark, 'the next time too'); assert.ok(await p.isChecked('.looks label:has-text("Dark") input'));
      await p.emulateMedia({ colorScheme: 'dark' }); await choose('Light'); assert.equal(await paper(), light, 'whatever the device says');
      await choose('Automatic'); assert.equal(await paper(), dark, 'what the device says');
    },
    async answers() {
      const p = await open('memory');
      const search = async (q) => { await p.fill('input[type=search]', q); await p.keyboard.press('Enter'); };
      await p.fill('textarea', 'Padlock on the cycle\nThe combination is 4412, turn left first.'); await p.click('main button:text-is("Save")');
      const card = p.locator('.memory:has-text("Padlock on the cycle")'); await card.waitFor();
      // a question is answered at once, and its source is one tap away
      await search('What is the combination of the padlock?');
      await p.waitForSelector('.answer:has-text("It says: The combination is 4412, turn left first.")');
      assert.deepEqual(await p.locator('.answer .cite').allTextContents(), ['1', '1']); assert.deepEqual(await p.locator('.sources li').allTextContents(), ['Padlock on the cycle']);
      await p.click('.answer .cite >> nth=0');
      assert.ok(await card.evaluate((el) => el === document.activeElement), 'the source');
      // anything else is only searched, until you ask
      await search('padlock combination'); await p.click('button:has-text("Answer from what I saved")');
      await p.waitForSelector('.answer .cite');
      assert.ok(await p.evaluate(() => document.activeElement.matches('.answer')), 'the place is kept');
      await search('padlock'); await p.waitForSelector('h2:text-is("1 match")'); assert.equal(await p.locator('.answer').count(), 0, 'one word is not a question');
      // too busy, then not
      await search('Busy padlock combination?'); await p.waitForSelector('.answer:has-text("The AI is busy right now")');
      await p.route('**/api/answer', (route) => route.fulfill({ json: { answer: null } })); await p.click('.answer button:text-is("Try again")');
      await p.waitForSelector('.answer:has-text("doesn’t seem to answer this")');
    },
    async pictures() {
      const p = await open('memory');
      await p.unroute(READ);
      const pick = (...files) => p.setInputFiles('input[aria-label="Add files"]', files.map(([name, ...size]) => ({ name, mimeType: 'image/png', buffer: png(...size, [225, 230, 250]) })));
      await pick(['Screenshot_20261223-165032.png', 1200, 2600]);
      await p.waitForSelector('dialog:has-text("Save this picture") img');
      assert.equal(await p.inputValue('dialog input'), '', 'a name made up by the phone is not kept');
      await p.fill('dialog textarea', 'For the hostel office #hostel'); await p.click('dialog button:text-is("Save")'); await closed(p);
      // named and described by what it says
      const card = p.locator('.memory:has-text("Hostel no-dues form")');
      await card.locator('text=A photo of a notice').waitFor();
      assert.deepEqual(await card.locator('img').evaluate((img) => img.decode().then(() => [img.naturalWidth, img.naturalHeight])), [480, 672], 'the top of it, made small');
      await p.fill('input[type=search]', 'warden signature'); await p.keyboard.press('Enter');
      await p.waitForSelector('.memory mark:text-is("warden")');
      await card.locator('.shot').click(); await p.waitForSelector('dialog mark:text-is("warden")');
      assert.deepEqual(await p.locator('dialog .look img').evaluate((img) => img.decode().then(() => [img.naturalWidth, img.naturalHeight])), [936, 2029], 'small enough to keep, large enough to read');
      await p.click('dialog .look'); await p.waitForSelector('dialog .look[aria-pressed=true]');
      await p.click('dialog button:text-is("Copy")'); assert.match(await p.evaluate(() => navigator.clipboard.readText()), /^OFFICE OF THE WARDEN\r?\n.*signature/s);
      await p.click('dialog button:text-is("Close")'); await closed(p);
      await card.locator('[aria-label^="Edit"]').click();
      assert.equal(await p.inputValue('dialog textarea'), 'For the hostel office #hostel'); assert.equal(await p.locator('dialog select').count(), 0, 'a picture stays a picture');
      await p.fill('dialog input', 'No-dues notice'); await p.click('dialog button:text-is("Save")'); await closed(p);
      await p.waitForSelector('.memory:has-text("No-dues notice") mark:text-is("warden")');
      // the date on it is suggested as a deadline
      await p.click('nav a:text-is("Deadlines")'); await p.waitForSelector('section:has(h2:text-is("Found for you")) li:has-text("Hostel no-dues form"):has-text("a picture you saved")');
      // pasted, or dropped, on any page
      const give = (type, ...names) => p.evaluate(async ([type, names]) => {
        const canvas = new OffscreenCanvas(300, 200), data = new DataTransfer();
        canvas.getContext('2d').fillRect(0, 0, 300, 200);
        for (const name of names) data.items.add(new File([await canvas.convertToBlob()], name, { type: 'image/png' }));
        document.body.dispatchEvent(type === 'paste' ? new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true }) : new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
      }, [type, names]);
      await give('paste', 'image.png'); await p.waitForSelector('dialog:has-text("Save this picture")'); await p.click('dialog button:text-is("Cancel")'); await closed(p);
      await give('drop', 'Lab timetable.png', 'IMG_2041.png'); await p.waitForSelector('#toast:has-text("2 files added")');
      // and everything is in the download
      const { memories, pictures } = await download(p), kept = memories.filter((m) => m.picture);
      assert.ok(kept.some((m) => m.title === 'Lab timetable') && kept.length === 3);
      assert.deepEqual(kept.map((m) => m.file).sort(), pictures.sort());
      // a copy with a picture and a long document can be put back. Only those two are in it, because the other checks change the same account at the same time.
      const lab = kept.find((m) => m.title === 'Lab timetable'), bytes = (id) => p.evaluate(async (id) => [...new Uint8Array(await (await fetch(`/api/pictures/${id}?saved=2`)).arrayBuffer())], id), before = await bytes(lab.id), table = { ...lab, title: 'Copied timetable', created_at: '2026-01-02T03:04:06.789Z' };
      const handbook = { kind: 'Document', title: 'Copied handbook', body: '#copied', url: null, description: 'Zygote page 1', unit: 'page', picture: '', created_at: '2026-01-02T03:04:05.678Z', parts: Array.from({ length: 45 }, (_, i) => ({ page: i + 1, last: i + 1, text: `Zygote page ${i + 1}` })) };
      const copy = (memories, files) => zipOf([['life-os-data.json', new TextEncoder().encode(JSON.stringify({ exported_at: 'now', todos: [], deadlines: [], transactions: [], decisions: [], memories }))], ...files]).arrayBuffer().then(Buffer.from);
      const good = await copy([handbook, table], [[lab.file, new Uint8Array(before)]]);
      const putBack = async (buffer, says) => {
        const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('button:text-is("Put a copy back")')]);
        await chooser.setFiles({ name: 'life-os-data.zip', mimeType: 'application/zip', buffer });
        await p.waitForSelector(`#toast:has-text("${says}")`);
      };
      await putBack(await copy([handbook, table], [[lab.file, new Uint8Array(before.slice(0, 40))]]), 'This file is damaged');
      await putBack(await copy([handbook, table], []), 'The pictures of this copy are missing');
      p.once('dialog', (d) => d.accept()); await putBack(good, 'Added 2 things');
      await putBack(good, 'Everything in this copy is already here.');
      const now = await download(p), labs = now.memories.filter((m) => m.title === 'Copied timetable'), books = now.memories.filter((m) => m.title === 'Copied handbook');
      assert.deepEqual([labs.length, books.length], [1, 1]); assert.deepEqual(books[0].parts, handbook.parts);
      assert.deepEqual(await bytes(labs[0].id), before, 'exactly the same picture');
      // it needs whoever saved it
      const src = await p.evaluate(async (id) => { const url = `/api/pictures/${id}?saved=1`; await (await fetch(url)).blob(); return url; }, kept[0].id);
      assert.equal(await p.evaluate(async (url) => (await fetch(url)).headers.get('Content-Type'), src), 'image/webp');
      await p.context().clearCookies(); assert.equal(await p.evaluate(async (url) => (await fetch(url)).status, src), 401, 'the copy the browser keeps is not for everyone');
    },
    async documents() {
      const p = await open('memory');
      const pick = (...files) => p.setInputFiles('input[aria-label="Add files"]', files.map(([name, buffer]) => ({ name, mimeType: '', buffer: Buffer.from(buffer) })));
      await pick(['OS_lecture 4.pptx', pptx([['Paging', 'A TLB caches| recent translations'], ['Thrashing means constant paging']])]);
      await p.waitForSelector('dialog:has-text("Add this file")');
      assert.equal(await p.inputValue('dialog input >> nth=0'), 'OS lecture 4');
      await p.click('dialog button:text-is("Add")'); await closed(p);
      await p.waitForSelector('.memory:has-text("OS lecture 4"):has-text("Document ·")');
      await p.fill('input[type=search]', 'thrashing'); await p.keyboard.press('Enter');
      await p.waitForSelector('.memory mark:text-is("Thrashing")');
      // Word notes down where its pages began
      await pick(['Thesis.docx', docx([`Chapter one. ${'Soil samples were taken. '.repeat(60)}`, '\fChapter two', `Earthworms like clay. ${'More about soil. '.repeat(60)}`])]);
      await p.waitForSelector('dialog:has-text("All 2 pages can be searched")'); await p.click('dialog button:text-is("Add")'); await closed(p);
      await p.fill('input[type=search]', 'earthworms'); await p.keyboard.press('Enter');
      await p.waitForSelector('.memory:has-text("Thesis") button:text-is("Page 2")');
      await pick(['Lab report.docx', docx(['Titration of oxalic| acid', 'Burette readings'])], ['Marks.xlsx', xlsx([[['Course', 'Quiz 1'], ['CS F212', 18]], [['Room', 'NAB 5101']]])], ['ideas.txt', '#include <stdio.h> is not a tag, #chemistry is'], ['page.html', '<!doctype html><title>Saved page</title><script>no()</script><p>Refractive index of glass</p>']);
      await p.waitForSelector('#toast:has-text("4 files added")');
      const texts = Object.fromEntries((await api('GET', 'export')).memories.map((m) => [m.title, m.body]));
      assert.equal(texts.Marks, 'Course · Quiz 1\nCS F212 · 18\n\nRoom · NAB 5101');
      assert.deepEqual([texts['OS lecture 4'], texts['Lab report'], texts.page], ['Paging\nA TLB caches recent translations\n\nThrashing means constant paging', 'Titration of oxalic acid\nBurette readings', 'Saved page\nRefractive index of glass']);
      await pick(['old.doc', [0xd0, 0xcf, 0x11, 0xe0, 0]]);
      await p.waitForSelector('dialog:has-text("Save it in the newer format")');
      await p.click('dialog button:text-is("Close")'); await closed(p);
    },
    async chats() {
      const p = await open('memory');
      const pick = (name, text) => p.setInputFiles('input[aria-label="Add files"]', { name, mimeType: '', buffer: Buffer.from(text) });
      const line = (time, who, text) => `23/12/25, ${time} - ${who}: ${text}`;
      const group = [line('9:41 pm', 'Asha', 'Good notes https://chat.example/joins'), line('9:42 pm', 'Ravi', 'thanks'), line('9:43 pm', 'Asha', '<Media omitted>')];
      // a chat with others: the links are offered first
      await pick('WhatsApp Chat with CS group.txt', group.join('\n'));
      await p.waitForSelector('dialog:has-text("2 messages from 2 people")');
      assert.ok(await p.isChecked('dialog label:has-text("Only links") input'));
      await p.getByLabel('Tag (optional)').fill('DBMS links'); await p.click('dialog button:text-is("Save")'); await closed(p);
      await p.waitForSelector('#toast:has-text("1 link saved")');
      const item = p.locator('.memory:has-text("Good notes")');
      assert.match(await item.textContent(), /chat\.example · 23 Dec 2025.*#dbms-links/, 'with its own date and tag');
      // the chat with yourself, from an iPhone: every message
      const own = ['[23/12/25, 9:41:05 PM] Me: Locker code is on the blue card', '[23/12/25, 9:42:05 PM] Me: Gift idea for mom: ceramic planter'];
      await pick('WhatsApp Chat - Me.zip', zip({ '_chat.txt': own.join('\r\n') }));
      await p.waitForSelector('dialog:has-text("2 messages from 1 person")');
      assert.ok(await p.isChecked('dialog label:has-text("Every message") input')); assert.ok(await p.isDisabled('dialog label:has-text("Only links") input'));
      await p.click('dialog button:text-is("Save")'); await closed(p);
      await p.waitForSelector('#toast:has-text("2 messages saved")');
      await p.waitForSelector('.memory:has-text("ceramic planter"):has-text("#whatsapp")');
      // a longer export of the same chat later adds only what is new
      await pick('WhatsApp Chat - Me.zip', zip({ '_chat.txt': [...own, '[24/12/25, 8:00:00 AM] Me: Return the calculator'].join('\r\n') }));
      await p.click('dialog button:text-is("Save")'); await closed(p);
      await p.waitForSelector('#toast:has-text("1 message saved. 2 already saved")');
    },
    async takeout() {
      const p = await open('memory');
      const pick = () => p.setInputFiles('input[aria-label="Add files"]', { name: 'takeout-20261223T101500Z-001.zip', mimeType: 'application/zip', buffer: takeout });
      await pick(); await p.waitForSelector('dialog:has-text("6 things chosen")');
      await p.uncheck('dialog label:has-text("Archived Keep notes") input'); await p.waitForSelector('dialog:has-text("5 things chosen")');
      await p.click('dialog button:text-is("Import")'); await closed(p); await p.waitForSelector('#toast:has-text("5 things imported")');
      await p.fill('input[type=search]', 'mess timings breakfast'); await p.keyboard.press('Enter');
      assert.match(await p.locator('.memory:has-text("Mess timings")').first().textContent(), /Note · .*Nov.* 2023.*Breakfast 7:30 to 9:15.*#hostel-life.*#food/s, 'as written, with its own date and labels');
      const { results } = await api('GET', 'memories?q=&tag=exam-prep');
      assert.deepEqual(results.map((m) => [m.kind, m.url]), [['Video', 'https://www.youtube.com/watch?v=_1234567890'], ['Video', 'https://www.youtube.com/watch?v=aBcDeFgHiJk']], 'the newest first');
      await pick(); await p.click('dialog button:text-is("Import")'); await closed(p); await p.waitForSelector('#toast:has-text("1 thing imported. 5 already saved")');
    },
    async zips() {
      const p = await open('memory'), slides = pdf([['Armstrong axioms and closure']], 'Unit four');
      const pick = (extra) => p.setInputFiles('input[aria-label="Add files"]', { name: 'DBMS slides-20261223T101500Z-001.zip', mimeType: 'application/zip', buffer: zip({ 'DBMS slides/Unit 4.pdf': slides, 'DBMS slides/Lossless joins.txt': 'Decomposition without losing rows', 'DBMS slides/notes.txt': 'Skip me', ...extra }) });
      await pick({ 'DBMS slides/broken.pdf': '%PDF- not really' }); await p.waitForSelector('dialog:has-text("4 files chosen")');
      assert.equal(await p.getByLabel('Tag for all of them (optional)').inputValue(), 'dbms-slides');
      await p.uncheck('dialog label:has-text("notes.txt") input'); await p.click('dialog button:text-is("Add")');
      // what went wrong is said, and what is saved is not saved twice
      await p.waitForSelector('dialog .error:has-text("broken.pdf")'); await p.waitForSelector('dialog:has-text("2 of 3 files added")');
      assert.deepEqual(await p.locator('dialog label:has(:checked)').allTextContents(), ['broken.pdf']);
      p.once('dialog', (d) => d.accept()); await p.keyboard.press('Escape'); await closed(p); await p.reload(); await p.waitForSelector('.memory');
      await p.click('.chip:text-is("#dbms-slides")'); await p.waitForFunction(() => document.querySelectorAll('.memory').length === 2);
      await p.waitForSelector('.memory:has-text("Lossless joins")'); await p.waitForSelector('.memory:has-text("Unit four")');
    },
    async oneLine() {
      // on a phone there is one line to write on, until it is touched
      const p = await open('memory', { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true }), save = p.locator('main button:text-is("Save")');
      await p.waitForSelector('.memory'); assert.equal(await save.isVisible(), false);
      assert.ok((await p.locator('.memory').first().boundingBox()).y < 600, 'what is saved is in view');
      await p.tap('main textarea'); await save.waitFor(); await p.fill('main textarea', 'Lamp is in the common room'); await p.reload();
      await save.waitFor(); assert.equal(await p.inputValue('main textarea'), 'Lamp is in the common room', 'a draft opens it');
      await save.tap(); await p.waitForSelector('#toast:has-text("Saved to memory")');
    },
    async bookmarks() {
      const p = await open('memory');
      const pick = () => p.setInputFiles('input[aria-label="Add files"]', { name: 'b.html', mimeType: 'text/html', buffer: bookmarks });
      await pick();
      await p.waitForSelector('dialog:has-text("4 links chosen")');
      await p.uncheck('dialog label:has-text("Old stuff") input');
      await p.waitForSelector('dialog:has-text("3 links chosen")');
      await p.click('dialog button:text-is("Import")'); await closed(p);
      await p.waitForSelector('#toast:has-text("3 links imported")');
      await p.click('.chip:text-is("#machine-learning")');
      await p.waitForFunction(() => document.querySelectorAll('.memory').length === 2);
      const item = p.locator('.memory:has-text("Backpropagation")');
      assert.equal(await item.locator('a.name').getAttribute('href'), 'https://ml.example/backprop');
      assert.match(await item.textContent(), /ml\.example · .*Nov.* 2023/, 'keeps the date it was bookmarked');
      await pick(); await p.click('dialog button:text-is("Import")'); await closed(p);
      await p.waitForSelector('#toast:has-text("1 link imported. 3 already saved")');
    },
    async sharedFiles() {
      const p = await open('overview', INSTALLED);
      await p.evaluate(() => navigator.serviceWorker.ready);
      await p.waitForFunction(() => navigator.serviceWorker.controller);
      await p.evaluate(async (bytes) => { // what Android does when a file is shared to an installed app
        const form = Object.assign(document.createElement('form'), { method: 'post', action: '/share', enctype: 'multipart/form-data' });
        const input = Object.assign(document.createElement('input'), { type: 'file', name: 'file' }), files = new DataTransfer();
        files.items.add(new File([new Uint8Array(bytes)], 'timetable.pdf', { type: 'application/pdf' }));
        input.files = files.files; form.append(input); document.body.append(form); form.submit();
      }, [...pdf([['Monday 9 am Signals, 11 am Networks']])]);
      await p.waitForSelector('dialog:has-text("Add this file")');
      assert.equal(await p.inputValue('dialog input >> nth=0'), 'timetable');
      await p.click('dialog button:text-is("Cancel")'); await closed(p);
      await p.reload(); await p.waitForSelector('.memory');
      assert.equal(await p.locator('dialog[open]').count(), 0, 'offered once');
    },
    async reminders() {
      const p = await open('overview', INSTALLED);
      // Automated browsers have no push service, so the subscription itself is a stand-in.
      await p.addInitScript(() => {
        const made = { endpoint: 'http://localhost:9692/ui', toJSON: () => ({ endpoint: 'http://localhost:9692/ui', keys: { p256dh: 'B' + 'A'.repeat(86), auth: 'A'.repeat(22) } }), unsubscribe: async () => { sessionStorage.removeItem('sub'); return true; } };
        PushManager.prototype.getSubscription = async () => (sessionStorage.getItem('sub') ? made : null);
        PushManager.prototype.subscribe = async () => { sessionStorage.setItem('sub', '1'); return made; };
      });
      await p.goto(U + '/#connect'); await p.reload();
      // going to another app to paste something and coming back leaves the steps open
      await p.click('summary:text-is("Set up your phone")'); await p.waitForSelector('li:has-text("Install MacroDroid")');
      await p.evaluate(() => { document.querySelector('main').dataset.same = 'yes'; document.dispatchEvent(new Event('visibilitychange')); });
      await p.waitForTimeout(400);
      assert.ok(await p.locator('main[data-same] li:has-text("Install MacroDroid")').isVisible());
      // refused by the server: it must not claim to be on
      await p.route('**/api/reminders', (route) => route.fulfill({ status: 400, json: { error: 'Not now' } }), { times: 1 });
      await p.click('button:text-is("Turn on reminders")');
      await p.waitForSelector('#toast.show:has-text("Not now")');
      await p.click('button:text-is("Turn on reminders")');
      await p.waitForSelector('text=On for this device.');
      assert.equal(await p.inputValue('#remind-hour'), '8');
      await p.selectOption('#remind-hour', { label: '7 am' }); await p.waitForSelector('#toast.show:has-text("Saved")');
      await p.reload(); await p.waitForSelector('#remind-hour');
      assert.equal(await p.inputValue('#remind-hour'), '7');
      assert.equal((await api('GET', 'state')).reminders, true);
      await p.click('button:text-is("Turn off here")');
      await p.waitForSelector('button:text-is("Turn on reminders")');
      assert.equal((await api('GET', 'state')).reminders, false);
    },
    async macro() {
      const p = await open('connect');
      await p.click('summary:text-is("Set up your phone")');
      const [saved] = await Promise.all([p.waitForEvent('download'), p.click('button:text-is("Download macro")')]);
      assert.equal(saved.suggestedFilename(), 'FamPay-to-LIFE-OS.macro');
      // Send what the macro would send. A message without an amount of money leaves nothing for the other tests to see.
      const { requestConfig: r } = JSON.parse(readFileSync(await saved.path(), 'utf8')).macro.m_actionList[0];
      const send = async (token) => { const res = await fetch(r.urlToOpen, { method: 'POST', headers: { 'Content-Type': r.contentType, [r.headerParams[0].paramName]: token }, body: r.contentBodyText.replace('{not_title}', 'Hello').replace('{notification}', 'there') }); return [res.status, (await res.json()).status]; };
      assert.deepEqual(await send(r.headerParams[0].paramValue), [200, 'ignored']);
      assert.equal((await send(r.headerParams[0].paramValue + 'x'))[0], 401);
      await p.click('summary:has-text("Make the macro by hand")'); await p.waitForSelector('li:has-text("Add a header named Authorization")');
    },
    async notification() {
      await moneyDone; // both add payments without a label
      const p = await open('overview', INSTALLED);
      await p.evaluate(() => navigator.serviceWorker.ready);
      const cdp = await p.context().newCDPSession(p);
      const id = new Promise((yes) => cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => e.registrations[0] && yes(e.registrations[0].registrationId)));
      await cdp.send('ServiceWorker.enable');
      await api('POST', 'transactions', { amount: 7700, direction: 'out', day: day(0), payee: 'Notified Shop', category: '' });
      const tx = (await api('GET', 'state')).transactions.find((t) => t.payee === 'Notified Shop');
      const message = { title: 'What was ₹77 for?', body: 'Paid to Notified Shop', tag: `payment-${tx.id}`, url: '/#ask', actions: [{ action: `label/${tx.id}/Travel`, title: 'Travel' }] };
      const shown = () => p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.title, n.body, n.actions.map((a) => a.title).join()].join('|')));
      // Chrome's test tool loses about one in ten that are sent right after the page opens. A second one with the same tag would only replace the first.
      let there = [];
      for (let i = 0; i < 150 && !there.length; i++) {
        if (i % 30 === 0) await cdp.send('ServiceWorker.deliverPushMessage', { origin: U, registrationId: await id, data: JSON.stringify(message) });
        await p.waitForTimeout(100); there = await shown();
      }
      assert.deepEqual(there, ['What was ₹77 for?|Paid to Notified Shop|Travel']);
      // pressing the button on it labels the payment without opening the app
      const worker = p.context().serviceWorkers()[0];
      await worker.evaluate(async (action) => {
        const [notification] = await self.registration.getNotifications();
        self.dispatchEvent(new NotificationEvent('notificationclick', { notification, action }));
      }, `label/${tx.id}/Travel`);
      for (let i = 0; i < 40; i++) {
        if ((await api('GET', 'state')).transactions.find((t) => t.id === tx.id).category === 'Travel') return;
        await p.waitForTimeout(100);
      }
      assert.fail('the payment was not labelled');
    },
    async opening() {
      const p = await open('todo', INSTALLED);
      await p.evaluate(() => navigator.serviceWorker.ready);
      await p.waitForFunction(() => navigator.serviceWorker.controller);
      await p.reload(); await p.waitForSelector('nav');
      await p.waitForFunction(async () => await caches.match('/api/state'));
      // The next start is on a slow connection, with something new waiting on the server.
      await api('POST', 'todos', { title: 'Added on the laptop' });
      const context = p.context();
      let answer; const slow = new Promise((r) => { answer = r; });
      await context.route('**/api/state', async (route) => { await slow; await route.continue(); });
      const start = Date.now();
      await p.reload(); await p.waitForSelector('nav');
      assert.ok(Date.now() - start < 5000, 'opens without waiting for the server');
      assert.equal(await p.locator('li:has-text("Added on the laptop")').count(), 0);
      await p.fill('#todo-input', 'half typed'); answer();
      await p.waitForTimeout(1200);
      assert.equal(await p.inputValue('#todo-input'), 'half typed', 'the latest does not wipe what is being typed');
      await p.fill('#todo-input', ''); await p.evaluate(() => document.activeElement.blur());
      await p.waitForSelector('li:has-text("Added on the laptop")');
      await context.unroute('**/api/state');
      // a new version of the app replaces the copy on the device, and says so
      await p.evaluate(async () => { await (await caches.open('shell')).put('/style.css', new Response('old')); navigator.serviceWorker.controller.postMessage('check'); });
      await p.waitForSelector('#toast.show:has-text("new version")');
      assert.ok(await p.evaluate(async () => (await (await caches.match('/style.css')).text()).length > 5000));
      await p.click('#toast button:text-is("Use it now")'); await p.waitForSelector('nav');
    },
    async offline() {
      await api('POST', 'memories', { text: 'Spare key is under the flowerpot' }); // one of its own, because the other checks save more than fits on one page
      const p = await open('memory', INSTALLED);
      await p.waitForSelector('.memory:has-text("Spare key")');
      await p.evaluate(() => navigator.serviceWorker.ready);
      await p.waitForFunction(() => navigator.serviceWorker.controller);
      await p.reload(); await p.waitForSelector('.memory');
      await p.waitForFunction(async () => (await caches.match('/')) && (await caches.match('/api/state')) && (await caches.match('/api/memories')));
      await p.context().setOffline(true);
      await p.goto(U + '/'); await p.reload();
      await p.waitForSelector('.offline:has-text("No connection")');
      await p.screenshot({ path: shot('offline') });
      await p.click('nav a:text-is("Memory")');
      await p.waitForSelector('.memory:has-text("Spare key")');
      await p.fill('input[type=search]', 'flowerpot'); await p.keyboard.press('Enter');
      await p.waitForFunction(() => document.querySelectorAll('.memory').length === 1);
      assert.match(await p.textContent('main'), /matched by exact words/);
      // things written now wait on the device
      await p.fill('textarea', 'Written with no signal'); await p.click('main button:text-is("Save")');
      await p.waitForSelector('#toast.show:has-text("Kept on this device")');
      await p.click('nav a:text-is("To-do")');
      await p.fill('#todo-input', 'Offline errand'); await p.keyboard.press('Enter');
      await p.waitForSelector('.offline:has-text("2 new things")');
      await p.context().setOffline(false);
      await p.click('.offline button').catch(() => {}); // it may already have noticed by itself
      await p.waitForSelector('li:has-text("Offline errand")');
      assert.equal((await api('GET', 'memories?q=signal')).results[0].title, 'Written with no signal');
      assert.equal(await p.locator('.offline').count(), 0);
    },
    async share() {
      const p = await open('/?share_title=Attention+explained&share_text=Attention+explained+https%3A%2F%2Fexample.com%2Fa&share_url=https%3A%2F%2Fexample.com%2Fa');
      await p.waitForSelector('textarea');
      assert.equal(await p.inputValue('textarea'), 'Attention explained https://example.com/a');
      assert.equal(new URL(p.url()).search, '', 'shared text does not stay in the address');
    },
    async decisions() {
      const p = await open('decisions');
      await p.waitForSelector('text=What you’ve learned');
      await p.click('button:has-text("New decision")');
      // what earlier decisions say, while there is still time to use it
      await p.getByLabel('Area (optional)').selectOption('College');
      await p.waitForSelector('dialog .past:has-text("College: your predictions came true"):has-text("Ask two people before committing.")');
      await p.check('dialog input[value=made]'); await p.locator('dialog').getByLabel('How sure are you?').selectOption('80');
      await p.waitForSelector('dialog:has-text("When you said 80% before, you were right")');
      await p.getByLabel('Area (optional)').selectOption(''); await p.check('dialog input[value=thinking]');
      // and what Memory has about it, to read without leaving the form
      await p.getByLabel('What are you deciding?').fill('Which options pricing course to take'); await p.keyboard.press('Tab');
      await p.click('dialog summary:has-text("Options pricing: Black-Scholes")');
      assert.ok(await p.locator('dialog details p:has-text("volatility and time")').isVisible());
      await p.getByLabel('What are you deciding?').fill('Take the internship');
      await p.getByLabel('Options (optional)').fill('Take it\nDecline');
      await p.click('dialog button:text-is("Save")'); await closed(p);
      // first thought over, then decided
      const mine = p.locator('section:has(h2:text-is("Still deciding")) li:has-text("Take the internship")');
      await mine.waitFor();
      assert.match(await mine.textContent(), /Take it \/ Decline/);
      await mine.locator('button:text-is("Decide")').click();
      await p.click('dialog .chip:text-is("Take it")');
      assert.equal(await p.getByLabel('What did you choose?').inputValue(), 'Take it');
      await p.click('dialog button:text-is("Save")');
      assert.ok(await p.locator('dialog[open]').count(), 'a prediction is needed');
      await p.getByLabel('What do you predict will happen?').fill('I get a return offer');
      await p.click('dialog button:text-is("Save")'); await closed(p);
      await p.waitForSelector('section:has(h2:text-is("Waiting to see")) li:has-text("Take the internship")');
      // leaving a half-written form asks first
      await p.click('button:has-text("New decision")');
      await p.getByLabel('What are you deciding?').fill('Half');
      p.once('dialog', (d) => d.dismiss());
      await p.click('dialog button:text-is("Cancel")');
      assert.ok(await p.locator('dialog[open]').count(), 'nothing typed is lost by accident');
      p.once('dialog', (d) => d.accept());
      await p.click('dialog button:text-is("Cancel")'); await closed(p);
      const due = p.locator('button:text-is("Record")');
      const before = await due.count();
      await due.first().click(); await p.click('dialog button:has-text("Too early")'); await closed(p);
      await p.waitForSelector('#toast:has-text("ask again")');
      await p.waitForFunction((n) => [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Record').length === n, before - 1);
      await due.first().click(); await p.check('dialog input[value="1"]'); await p.click('dialog button:text-is("Save")'); await closed(p);
      await p.click('summary:has-text("By area")');
    },
    async predictions() {
      const p = await open('decisions');
      await p.getByLabel('What do you predict?').fill('I will finish the lab file tomorrow');
      assert.equal(await p.getByLabel('Check on').inputValue(), day(1), 'takes the day from the words');
      await p.getByLabel('How sure are you?').selectOption('80'); await p.click('button:text-is("Predict")');
      await p.waitForSelector('#toast:has-text("We’ll ask on")');
      const item = p.locator('section:has(h2:text-is("Waiting to see")) li:has-text("finish the lab file")');
      await item.waitFor();
      assert.match(await item.textContent(), /80%.*Prediction/s);
      await item.locator('.row').click(); await p.click('dialog button:text-is("Record what happened")');
      await p.check('dialog input[value="1"]'); await p.click('dialog button:text-is("Save")'); await closed(p);
      await p.waitForSelector('section:has(h2:text-is("Outcomes")) li:has-text("finish the lab file"):has-text("Came true")');
      // and from the box that takes anything
      await p.keyboard.press('Control+k'); await p.fill('dialog .anything input', '70% sure the mess has paneer on friday');
      await p.waitForSelector('dialog .chip.primary:has-text("Add prediction, 70% sure")'); await p.keyboard.press('Enter'); await closed(p);
      await p.waitForSelector('li:has-text("the mess has paneer on friday")');
    },
    async restore() {
      const p = await open('todo');
      await p.fill('#todo-input', 'Bring the copy back'); await p.keyboard.press('Enter');
      await p.waitForSelector('li:has-text("Bring the copy back")');
      // Only this check's to-do is in the copy, because the other checks change the same account at the same time.
      const all = await download(p), copy = { ...all, todos: all.todos.filter((t) => t.title === 'Bring the copy back'), deadlines: [], transactions: [], decisions: [], memories: [] };
      const choose = async (name, text) => {
        const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('button:text-is("Put a copy back")')]);
        await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
      };
      // gone, then put back: it says what is new and asks first
      await p.click('nav a:text-is("To-do")'); await p.click('li .row:has-text("Bring the copy back")');
      p.once('dialog', (d) => d.accept()); await p.click('dialog button:text-is("Delete")'); await closed(p);
      await p.waitForSelector('li:has-text("Bring the copy back")', { state: 'detached' });
      await p.click('.connect');
      const asked = new Promise((resolve) => p.once('dialog', (d) => { resolve(d.message()); d.accept(); }));
      await choose('life-os-data.json', JSON.stringify(copy));
      assert.match(await asked, /1 to-do, 1 new[\s\S]*Add the 1 new thing\?/);
      await p.waitForSelector('#toast:has-text("Added 1 thing")');
      // the same copy again adds nothing
      await choose('life-os-data.json', JSON.stringify(copy));
      await p.waitForSelector('#toast:has-text("Everything in this copy is already here.")');
      // a damaged file says so
      await choose('life-os-data.json', '{"todos": [');
      await p.waitForSelector('#toast:has-text("This file is damaged")');
      await p.click('nav a:text-is("To-do")'); await p.waitForSelector('li:has-text("Bring the copy back")');
      assert.equal(await p.locator('li:has-text("Bring the copy back")').count(), 1, 'back once');
    },
    async keyboard() {
      const p = await open('overview');
      await p.keyboard.press('Tab');
      assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Skip to content');
      await p.keyboard.press('Enter');
      assert.equal(await p.evaluate(() => document.activeElement.id), 'main');
      await p.click('nav a:text-is("To-do")'); await p.waitForFunction(() => document.title === 'To-do · LIFE OS'); // the page fades in first
      assert.equal(await p.evaluate(() => document.activeElement.id), 'main', 'a new page takes focus');
      // a pop-up starts at its first field, not at the ×
      await p.click('nav a:text-is("Decisions")'); await p.click('button:text-is("New decision")');
      assert.match(await p.evaluate(() => document.activeElement.labels?.[0]?.textContent), /^What are you deciding/);
      await p.keyboard.press('Escape'); await closed(p);
      // on a phone, only when something has to be typed: the keyboard covers half of the screen
      const phone = await open('deadlines', { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
      await phone.tap('li .row:has-text("Passport renewal")'); await phone.waitForSelector('dialog[open]');
      assert.equal(await phone.evaluate(() => document.activeElement.id), 'dialog-title');
      await phone.tap('dialog [aria-label="Close this"]'); await closed(phone);
      await phone.tap('.plus'); await phone.waitForSelector('dialog .anything');
      assert.equal(await phone.evaluate(() => document.activeElement.dataset.key), 'quick');
    },
  };
  // All of them, or while working on something, only the ones named: node test/features.mjs memory money
  const names = Object.keys(features).filter((name) => process.argv.length < 3 || process.argv.includes(name));
  const seen = (name) => Promise.all((pages[name] ?? []).map((p, i) => p.screenshot({ path: shot(`failed-${name}-${i + 1}`), timeout: 5000 }).catch(() => {}).then(() => p.evaluate(() => `${location.hash} ${document.querySelector('dialog[open]')?.innerText ?? ''} ${document.getElementById('toast')?.textContent}`.replace(/\s+/g, ' ').slice(0, 300))).catch(() => 'closed')));
  await few(names.map((name) => async () => {
    try { await running.run(name, features[name]); } catch (e) { problems.push(`FEATURE ${name}: ${e.message.split('\n').slice(0, 5).join(' ')}\n   On screen: ${(await seen(name)).join(' | ')}`); }
  }));
});
