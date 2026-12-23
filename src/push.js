// Notifications to a browser, following the Web Push standards.
// Messages are encrypted for the one browser that subscribed (RFC 8291), so Google, Apple or Mozilla
// can deliver them but not read them. Each request is signed with our own key (RFC 8292).
import { b64, bytes, concat, unb64 } from './bytes.js';

export const pushReady = (env) => !!env.VAPID_JWK;
const publicKey = ({ x, y }) => b64(concat(new Uint8Array([4]), unb64(x), unb64(y)));
export const pushKey = (env) => (pushReady(env) ? publicKey(JSON.parse(env.VAPID_JWK)) : null);

/** Only the browser makers' own servers, so nobody can point LIFE OS at another address. */
export function pushAddress(env, endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !URL.canParse(endpoint)) return false;
  const { protocol, hostname, host } = new URL(endpoint);
  if (env.TEST_PUSH_HOST && host === env.TEST_PUSH_HOST) return true;
  return protocol === 'https:' && /(^|\.)(googleapis\.com|google\.com|mozilla\.com|windows\.com|apple\.com)$/.test(hostname);
}

async function hkdf(secret, salt, info, length) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** `fixed` sets the normally random key pair and salt, so a test can compare with the example in the standard. */
export async function encrypt(message, { p256dh, auth }, fixed) {
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const theirs = unb64(p256dh);
  const own = fixed?.keys ?? await crypto.subtle.generateKey(curve, true, ['deriveBits']);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', own.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, curve, false, []) }, own.privateKey, 256));
  const secret = await hkdf(shared, unb64(auth), concat(bytes('WebPush: info\0'), theirs, ours), 32);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(secret, salt, bytes('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(secret, salt, bytes('Content-Encoding: nonce\0'), 12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, concat(bytes(message), new Uint8Array([2]))));
  // Header: salt, record size 4096, key length 65, our public key.
  return concat(salt, new Uint8Array([0, 0, 16, 0, 65]), ours, sealed);
}

async function signature(env, audience, site) {
  const jwk = JSON.parse(env.VAPID_JWK);
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = (o) => b64(bytes(JSON.stringify(o)));
  const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: audience, exp: Math.floor(Date.now() / 1000) + 43200, sub: site })}`;
  return `vapid t=${text}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes(text)))}, k=${publicKey(jwk)}`;
}

/**
 * Sends each [subscription, message, minutes worth delivering] and forgets browsers that have unsubscribed.
 * Returns what happened to each: 'sent', 'gone' or 'failed'.
 */
export async function push(env, jobs) {
  const signed = new Map(); // one signature per push service is enough
  const sign = (sub) => {
    const { origin } = new URL(sub.endpoint), key = `${origin} ${sub.site}`;
    if (!signed.has(key)) signed.set(key, signature(env, origin, sub.site));
    return signed.get(key);
  };
  const results = await Promise.all(jobs.map(async ([sub, message, minutes]) => {
    try {
      const res = await fetch(sub.endpoint, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
        headers: { Authorization: await sign(sub), TTL: String(minutes * 60), Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' },
        body: await encrypt(JSON.stringify(message), sub),
      });
      await res.body?.cancel();
      if (res.ok) return 'sent';
      console.warn('Push refused', new URL(sub.endpoint).hostname, res.status);
      return res.status === 404 || res.status === 410 ? 'gone' : 'failed';
    } catch (e) { console.warn('Push failed', e.message); return 'failed'; }
  }));
  const gone = jobs.filter((_, i) => results[i] === 'gone').map(([sub]) => sub.id);
  if (gone.length) await env.DB.prepare('DELETE FROM push_subscriptions WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(gone)).run();
  return results;
}
