// Tests everything, backs up the live data if the database is changing, publishes, then checks the live site.
import { exec, execSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { promisify } from 'node:util';
import { addMissingSecrets } from './secrets.mjs';

const run = promisify(exec);
const env = { ...process.env, WRANGLER_HIDE_BANNER: 'true' };
const fail = (message) => { console.error('\n' + message); process.exit(1); };

const wrangler = async (args) => (await run(`npx wrangler ${args}`, { env, maxBuffer: 1 << 26 })).stdout;
const onlyTest = process.argv.includes('--only-test');
// Looked up while the tests run, to save time. A failure is reported once the tests are done.
const listed = onlyTest ? null : wrangler('d1 migrations list life-os --remote').then((out) => ({ out }), (error) => ({ error }));

console.log('Testing…');
// Two at a time: with more, a laptop on battery runs into the time limits. The order keeps the two that need a browser apart for as long as possible.
const suites = Object.entries({ features: 'node test/features.mjs', units: 'node --test test/*.test.js', accounts: 'node test/accounts.mjs', looks: 'node test/looks.mjs', reminders: 'node test/reminders.mjs' }), broken = [];
await Promise.all([1, 2].map(async () => {
  for (let next; (next = suites.shift());) {
    const start = Date.now(), [r] = await Promise.allSettled([run(next[1], { env })]);
    console.log(`  ${r.status === 'fulfilled' ? 'passed' : 'FAILED'}  ${next[0]}, ${Math.round((Date.now() - start) / 1000)} s`);
    if (r.status === 'rejected') broken.push(r);
  }
}));
if (broken.length) fail(broken.map((r) => (r.reason.stdout + r.reason.stderr).slice(-3000)).join('\n') + '\nNothing was published.');
if (onlyTest) process.exit(0);

// Backups hold people's data. The privacy page says that they go after 30 days, at the next update.
for (const f of existsSync('backups') ? readdirSync('backups') : []) {
  const day = /^(\d{4}-\d\d-\d\d)-\d\d-\d\d\.sql$/.exec(f)?.[1];
  if (day && Date.now() - Date.parse(day) > 30 * 864e5) { rmSync('backups/' + f); console.log(`Deleted a backup older than 30 days: ${f}`); }
}

const ask = async (sql) => JSON.parse(await wrangler(`d1 execute life-os --remote --json --command "${sql}"`))[0].results;
/** How many rows there are in each table. */
async function counts() {
  const tables = await ask("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite*' AND name NOT GLOB '_cf*' AND name <> 'd1_migrations'");
  return (await ask(`SELECT ${tables.map(({ name }) => `(SELECT COUNT(*) FROM ${name}) ${name}`).join(', ')}`))[0];
}

const { out, error } = await listed;
if (error) fail(`Could not reach the live database: ${error.message}`);
const pending = !/No migrations to apply/.test(out);
let before;
if (pending) {
  mkdirSync('backups', { recursive: true });
  const file = `backups/${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.sql`;
  await wrangler(`d1 export life-os --remote --output ${file}`);
  if (statSync(file).size < 1000) fail('The backup looks empty. Nothing was published.');
  before = await counts();
  console.log(`Backed up to ${file}`);
  execSync('npx wrangler d1 migrations apply life-os --remote', { env, stdio: ['ignore', 'ignore', 'inherit'] });
  const after = await counts();
  const lost = Object.keys(before).filter((t) => !(after[t] >= before[t]));
  if (lost.length) fail(`Rows are missing from ${lost.join(', ')} after the database change. Restore from ${file} before publishing.`);
  console.log(`Database updated, nothing lost: ${Object.entries(after).filter(([, n]) => n).map(([t, n]) => `${n} ${t}`).join(', ')}`);
}

const { made } = await addMissingSecrets();
if (made.length) console.log(`Created missing secrets: ${made.join(', ')}`);

const published = await wrangler('deploy');
if (!published.includes('*/10 * * * *')) console.warn('Reminders may not run: the schedule was not confirmed.');
const url = /https:\/\/[^\s]+\.workers\.dev/.exec(published)?.[0];
if (!url) fail('Published, but could not find the address to check.');
for (let i = 0; ; i++) {
  try {
    const [page, state, privacy, worker] = await Promise.all(['/', '/api/state', '/privacy', '/sw.js'].map((p) => fetch(url + p, { signal: AbortSignal.timeout(8000) })));
    if (page.status === 200 && state.status === 401 && privacy.status === 200 && worker.status === 200) break;
    throw new Error(`unexpected answers: ${page.status} ${state.status} ${privacy.status} ${worker.status}`);
  } catch (e) { if (i === 5) fail(`Published, but the live check failed: ${e.message}`); await new Promise((r) => setTimeout(r, 2000)); }
}
console.log(`Published and answering at ${url}`);
