// Creates the live secrets that do not exist yet. Existing ones are never changed, and nothing secret is printed except a new password.
import { execSync } from 'node:child_process';
import { randomBytes, webcrypto } from 'node:crypto';

export const token = () => randomBytes(24).toString('base64url');
const password = () => randomBytes(10).toString('hex').match(/.{5}/g).join('-');
/** The key that signs reminders. Replacing it would turn reminders off on every device. */
export async function signingKey() {
  const { privateKey } = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { kty, crv, x, y, d } = await webcrypto.subtle.exportKey('jwk', privateKey);
  return JSON.stringify({ kty, crv, x, y, d });
}

/** Returns { made: [names], password, values } where password is set only if one was created. flags: for another login or settings file. */
export async function addMissingSecrets(flags = '') {
  const have = new Set(JSON.parse(execSync(`npx wrangler secret list --format json ${flags}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })).map((s) => s.name));
  const makers = { APP_PASSWORD: password, SESSION_SECRET: token, INGEST_TOKEN: token, VAPID_JWK: signingKey };
  const made = {};
  for (const [name, make] of Object.entries(makers)) if (!have.has(name)) made[name] = await make();
  if (Object.keys(made).length) execSync(`npx wrangler secret bulk ${flags}`, { input: JSON.stringify(made), stdio: ['pipe', 'ignore', 'inherit'] });
  return { made: Object.keys(made), password: made.APP_PASSWORD, values: made };
}
