// A throwaway LIFE OS with a filled account, open in a real browser (Chrome), for features.mjs and looks.mjs.
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import { article, calendar } from './samples.mjs';
import { sandbox } from './server.mjs';

const SHOTS = new URL('../.wrangler/shots/', import.meta.url);
mkdirSync(SHOTS, { recursive: true });
export const shot = (name) => decodeURI(new URL(name + '.png', SHOTS).pathname).slice(process.platform === 'win32' ? 1 : 0);
export const day = (n) => new Date(Date.now() + 330 * 60000 + n * 864e5).toISOString().slice(0, 10);
const timezoneId = 'Asia/Kolkata'; // as on the phones it is made for, wherever the tests run
export const closed = (page) => page.waitForSelector('dialog', { state: 'hidden' });

/** Like Promise.allSettled over functions, but only a few at a time, so that a slow or busy computer does not run into time limits. */
export async function few(jobs, most = 7) {
  const left = [...jobs.entries()], outcomes = [];
  const lane = async () => { for (let next; (next = left.shift());) [outcomes[next[0]]] = await Promise.allSettled([next[1]()]); };
  await Promise.all(Array.from({ length: most }, lane));
  return outcomes;
}

/** Runs `checks` and reports. They get everything needed to use the app, and add to `problems`. */
export async function withBrowser(port, name, checks) {
  const server = sandbox(port), U = server.url, problems = [];
  process.on('unhandledRejection', (e) => problems.push(`Unhandled: ${e?.stack ?? e}`)); // or the run would stop here and leave its server behind
  // Stands in for other people's sites. It answers one hundred ports further on.
  const college = createServer((req, res) => {
    if (!req.url.endsWith('.html')) return res.end(calendar([['1', 'Compiler project', day(9), 'CS F363']]));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(article(req.url));
  }).listen(port + 100);
  let browser;
  try {
    [browser] = await Promise.all([chromium.launch({ channel: 'chrome' }), server.start({ TEST_PUSH_HOST: 'localhost:9692', TEST_NO_LIMIT: 1 })]);
    await checks({ ...(await fill(browser, U, problems)), U, problems, college: `http://localhost:${port + 100}/college.ics` });
  } catch (e) { problems.push(e.stack); } finally {
    await browser?.close();
    college.close(); college.closeAllConnections();
    await server.close();
  }
  if (problems.length) { console.error([...new Set(problems)].join('\n')); process.exitCode = 1; } else console.log(`All ${name} checks passed.`);
}

/** Logs in through the page and adds a bit of everything. */
async function fill(browser, U, problems) {
  const first = await browser.newContext({ timezoneId });
  const loginPage = await first.newPage();
  loginPage.setDefaultTimeout(45000);
  await loginPage.goto(U);
  await loginPage.fill('input[type=password]', 'wrong');
  await loginPage.click('button:has-text("Log in")');
  await loginPage.waitForSelector('text=not right');
  await loginPage.fill('input[type=password]', 'dev-password');
  await loginPage.click('button:has-text("Log in")');
  await loginPage.waitForSelector('text=Start here'); // a new account is told where to begin
  await loginPage.screenshot({ path: shot('new-account'), fullPage: true });
  const storageState = await first.storageState();
  const Cookie = `session=${storageState.cookies.find((c) => c.name === 'session').value}`;
  const api = async (method, path, data) => {
    const res = await fetch(`${U}/api/${path}`, { method, headers: { Cookie, ...(data && { 'Content-Type': 'application/json' }) }, body: data && JSON.stringify(data) });
    const out = await res.json();
    if (!res.ok) throw new Error(`${method} ${path}: ${out.error}`);
    return out;
  };
  const ingest = (path, body) => fetch(`${U}/ingest/${path}`, { method: 'POST', headers: { Authorization: 'Bearer dev-ingest-token', 'Content-Type': 'application/json' }, body }).then((r) => r.json());

  await Promise.all([
    ...[['Return library books', -2], ['Lab record', 0], ['DBMS assignment with a fairly long name that has to wrap on phones', 1, '17:00'], ['OS quiz', 4, '10:00'], ['Hostel fee', 4], ['Physics viva', 4], ['Scholarship form', 20], ['Passport renewal', 60]]
      .map(([title, n, due_time]) => api('POST', 'deadlines', { title, due_day: day(n), due_time, notes: n === 1 ? 'Upload as one PDF' : '' })),
    ...['Buy printer paper', 'Email Prof about project', 'Clean cupboard', 'Call home'].map((title) => api('POST', 'todos', { title })),
    ...[[34900, 'Subscriptions', 'Music'], [8650, 'Food', 'Dosa'], [120000, 'College', 'Books'], [4500, 'Food', 'Chai'], [23000, 'Travel', 'Bus home'], [15000, 'Fun', 'Movie']]
      .map(([amount, category, note], i) => api('POST', 'transactions', { amount, category, note, direction: 'out', day: day(-i), payee: i % 2 ? 'Campus Store' : '' })),
    api('POST', 'transactions', { amount: 500000, direction: 'in', day: day(0), payee: 'Mom' }),
    ...['Options pricing: Black-Scholes values an option from volatility and time #finance', 'Startup idea: split mess bills between roommates #idea #finance', 'Hostel wifi reset: LAN office, room 12 #hostel'].map((text) => api('POST', 'memories', { text })),
    api('POST', 'memories', { text: 'const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };', kind: 'Code' }),
    ...Array.from({ length: 17 }, (_, i) => api('POST', 'decisions', { title: `Decision ${i + 1}`, choice: 'Option A', reason: 'It felt right', prediction: 'It works out well', confidence: [60, 80, 90][i % 3], review_day: day(i === 16 ? 20 : 0), area: ['College', 'Money'][i % 2] })),
    api('POST', 'decisions', { title: 'Which elective to take', options: 'Game theory\nMachine learning', choice: '', review_day: day(1) }),
    ingest('gmail', JSON.stringify({ messages: [{ id: 'g1', subject: 'Internship form', from: 'Placement Unit', date: new Date().toISOString(), text: 'The last date to apply is tomorrow, 6 PM.' }] })),
    ingest('payment', 'You paid ₹120 to Ramesh Stores'),
    ingest('payment', 'Win up to ₹500 today'),
  ]);
  const state = await api('GET', 'state');
  // In a fixed order, because they were saved at the same moment.
  const number = (d) => Number(d.title.split(' ')[1]);
  const reviewed = state.decisions.filter((d) => d.review_day === day(0)).sort((a, b) => number(a) - number(b)).slice(0, 11);
  await Promise.all(reviewed.map((d, i) => api('PATCH', 'decisions/' + d.id, { correct: i % 2 === 0, outcome: 'Mixed', lesson: i < 2 ? 'Ask two people before committing.' : '' })));

  const open = async (hash, options = {}) => {
    const context = await browser.newContext({ timezoneId, viewport: { width: 1200, height: 900 }, storageState, permissions: ['clipboard-read', 'clipboard-write', 'notifications'], ...options });
    const page = await context.newPage();
    page.setDefaultTimeout(45000); // everything runs at once, so a busy computer can be slow. Loading the PDF reader has taken 21 s
    page.on('pageerror', (e) => problems.push(`${hash}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/status of (?:40[01]|503)|ERR_INTERNET_DISCONNECTED/.test(m.text())) problems.push(`${hash}: ${m.text()}`); });
    await page.goto(U + (hash.startsWith('/') ? hash : '/#' + hash));
    await page.waitForSelector('nav');
    return page;
  };
  return { api, ingest, open };
}
