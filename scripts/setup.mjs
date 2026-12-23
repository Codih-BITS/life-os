// Creates the Cloudflare database, deploys LIFE OS and sets its secrets. Safe to run again.
import { execSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { addMissingSecrets } from './secrets.mjs';

const CONFIG = 'wrangler.jsonc';
// `read` gives Wrangler no keyboard, so it cannot offer to edit the config itself.
const wrangler = (args) => execSync(`npx wrangler ${args}`, { stdio: 'inherit' });
const read = (args) => execSync(`npx wrangler ${args}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

try {
  const who = spawnSync('npx wrangler whoami', { shell: true, encoding: 'utf8' });
  if (/not authenticated/i.test(who.stdout + who.stderr)) wrangler('login');

  if (readFileSync(CONFIG, 'utf8').includes('REPLACE_ME')) {
    const find = () => JSON.parse(read('d1 list --json')).find((d) => d.name === 'life-os')?.uuid;
    let id = find();
    if (!id) { read('d1 create life-os --location apac'); id = find(); }
    if (!id) throw new Error('Could not find the new database.');
    writeFileSync(CONFIG, readFileSync(CONFIG, 'utf8').replace('REPLACE_ME', id));
  }

  wrangler('d1 migrations apply life-os --remote');
  wrangler('deploy');

  const { password } = await addMissingSecrets();

  console.log('\nLIFE OS is live at the workers.dev address above.');
  if (password) console.log(`\nYour password (shown only once, save it now): ${password}\n`);
  else console.log('Your password is unchanged. To set a new one: npx wrangler secret put APP_PASSWORD\n');
} catch (e) {
  console.error(`\nSetup stopped: ${e.message}\nFix the problem above and run npm run setup again.`);
  process.exit(1);
}
