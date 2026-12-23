// Publishes the team's own copy of LIFE OS, which has its own Cloudflare account and database. It never touches the main site.
// Cloudflare runs this after every merge, and with --preview for every pull request. The settings come from wrangler.jsonc, so a change there counts for both sites.
// The first time it runs on a computer, logged in to the team's account: node scripts/team-site.mjs --profile team
import { execSync } from 'node:child_process';
import { appendFileSync, cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { addMissingSecrets } from './secrets.mjs';

const preview = process.argv.includes('--preview'), profile = process.argv[process.argv.indexOf('--profile') + 1];
const LOGIN = process.argv.includes('--profile') ? ` --profile ${profile}` : '', FLAGS = `--config .team/wrangler.json${LOGIN}`;
const NAME = preview ? 'LIFE OS Preview' : 'LIFE OS Team', DATABASE = preview ? 'life-os-previews' : 'life-os-team'; // a change that is not merged yet must not reach the team's data
const env = { ...process.env, WRANGLER_HIDE_BANNER: 'true' };
const wrangler = (args, output = 'inherit') => execSync(`npx wrangler ${args}`, { env, encoding: 'utf8', stdio: ['ignore', output, 'inherit'] });

const settings = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/(^|\s)\/\/.*$/gm, '$1').replace(/,(\s*[}\]])/g, '$1')); // without comments
const [main] = settings.d1_databases;

// ---------- the database ----------

const databases = () => JSON.parse(wrangler(`d1 list --json${LOGIN}`, 'pipe'));
if (databases().some((d) => d.uuid === main.database_id)) { console.error('This login belongs to the main site. Nothing was changed. Use the login of the team’s account.'); process.exit(1); }
const find = () => databases().find((d) => d.name === DATABASE)?.uuid;
let id = find();
if (!id) { wrangler(`d1 create ${DATABASE} --location apac${LOGIN}`, 'pipe'); id = find(); }
if (!id) throw new Error('Could not find the new database.');

// ---------- the same app, with another name and a line that says where you are ----------

rmSync('.team', { recursive: true, force: true });
cpSync('public', '.team/public', { recursive: true });
const manifest = '.team/public/manifest.webmanifest';
writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, 'utf8')), name: NAME, short_name: NAME })); // its name on a phone's home screen
appendFileSync('.team/public/style.css', `
/* ---------- only on the team's site ---------- */
body::before {
  content: "${preview ? 'Preview' : 'Team site'}. Everyone on the team can read and change what you write here."; display: block;
  padding: calc(6px + env(safe-area-inset-top)) 16px 6px; background: #ffd970; color: #2b2100; font-size: .8125rem; font-weight: 600; text-align: center;
}
#app { position: relative; }
`);
const bindings = { vars: settings.vars, ai: settings.ai, ratelimits: settings.ratelimits, d1_databases: [{ ...main, database_name: DATABASE, database_id: id, migrations_dir: '../migrations' }] };
writeFileSync('.team/wrangler.json', JSON.stringify({ ...settings, $schema: undefined, main: '../src/index.js', assets: { ...settings.assets, directory: 'public' }, preview_urls: true, ...bindings, previews: bindings }, null, 2));

// ---------- online ----------

wrangler(`d1 migrations apply ${DATABASE} --remote ${FLAGS}`);
wrangler(`${preview ? 'preview' : 'deploy'} ${FLAGS}`);

if (!process.env.CI && !preview) { // passwords must not end up in the log of a build
  const { made, password, values } = await addMissingSecrets(FLAGS);
  if (made.length) console.log(`Created: ${made.join(', ')}`);
  if (password) { writeFileSync('team-site-password.txt', password + '\n'); console.log('The password for the team is in team-site-password.txt'); }
  for (const [name, value] of Object.entries(values)) execSync(`npx wrangler preview base-config secret put ${name} ${FLAGS}`, { env, input: value, stdio: ['pipe', 'ignore', 'inherit'] }); // the same ones for previews
}
