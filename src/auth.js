// Sessions, per-person phone tokens and Google sign-in.
import { b64, bytes, text, unb64 } from './bytes.js';

export const OWNER = 1;
const SESSION_DAYS = 180;

export async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', bytes(s))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i];
  return diff === 0;
}

const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));

/** purpose keeps a signature made for one use from being accepted for another. */
async function sign(env, purpose, message) {
  const key = await crypto.subtle.importKey('raw', bytes(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, bytes(`${purpose}\n${message}`)));
}
async function seal(env, purpose, data, minutes) {
  const sealed = b64(bytes(JSON.stringify({ ...data, exp: Date.now() + minutes * 60000 })));
  return `${sealed}.${await sign(env, purpose, sealed)}`;
}
async function open(env, purpose, sealed) {
  const [content, sig] = (sealed ?? '').split('.');
  if (!content || !sig || !(await same(sig, await sign(env, purpose, content)))) return null;
  const data = JSON.parse(text(unb64(content)));
  return data.exp > Date.now() ? data : null;
}

export function setCookie(url, name, value, seconds, sameSite = 'Strict') {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=${sameSite}; Max-Age=${seconds}${url.protocol === 'https:' ? '; Secure' : ''}`;
}
export function readCookie(request, name) {
  for (const part of (request.headers.get('Cookie') ?? '').split(/;\s*/)) if (part.startsWith(name + '=')) return part.slice(name.length + 1);
  return null;
}

// Changing the owner's password also ends the owner's sessions.
const sessionPurpose = (env, uid) => (uid === OWNER ? `session:${env.APP_PASSWORD}` : 'session');

export async function sessionCookie(env, url, uid) {
  const claim = `${uid}.${Date.now() + SESSION_DAYS * 864e5}`;
  return setCookie(url, 'session', `${claim}.${await sign(env, sessionPurpose(env, uid), claim)}`, SESSION_DAYS * 86400);
}

/** The id in a valid session cookie, or null. The account itself may have been deleted since. */
export async function sessionUser(request, env) {
  const m = /^(([1-9]\d{0,14})\.(\d+))\.([\w-]{43})$/.exec(readCookie(request, 'session') ?? '');
  if (!m || Number(m[3]) <= Date.now()) return null;
  const uid = Number(m[2]);
  return (await same(m[4], await sign(env, sessionPurpose(env, uid), m[1]))) ? uid : null;
}
export async function currentUser(request, env) {
  const uid = await sessionUser(request, env);
  return uid && env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first();
}

/** The token a person's phone and Gmail script use. It can add data to their account but never read it. */
export async function ingestToken(env, user) {
  if (user.id === OWNER && user.token_version === 1) return env.INGEST_TOKEN;
  const claim = `${user.id}.${user.token_version}`;
  return `${claim}.${await sign(env, 'ingest', claim)}`;
}
export async function ingestUser(env, token) {
  if (!token) return null;
  const m = /^([1-9]\d{0,14})\.(\d{1,9})\.[\w-]{43}$/.exec(token);
  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(m ? Number(m[1]) : OWNER).first();
  return user && (await same(token, await ingestToken(env, user))) ? user : null;
}

/** What "Connect Gmail" hands to the page in Google, which swaps it for the token above. It works for 15 minutes, so the token itself is never in an address. */
export const gmailCode = (env, user) => seal(env, 'gmail-link', { uid: user.id, version: user.token_version }, 15);
export async function gmailToken(env, code) {
  const claim = typeof code === 'string' ? await open(env, 'gmail-link', code) : null;
  const user = claim && await env.DB.prepare('SELECT * FROM users WHERE id = ? AND token_version = ?').bind(claim.uid, claim.version).first();
  return user ? ingestToken(env, user) : null;
}

/** The secret part of a person's calendar link. Unlike the token above it can read, but only deadlines. */
export async function calendarKey(env, user) {
  const claim = `${user.id}.${user.token_version}`;
  return `${claim}.${await sign(env, 'calendar', claim)}`;
}
export async function calendarUser(env, key) {
  const m = /^([1-9]\d{0,14})\.(\d{1,9})\.[\w-]{43}$/.exec(key);
  const user = m && await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(Number(m[1])).first();
  return user && (await same(key, await calendarKey(env, user))) ? user : null;
}

// ---------- Google ----------

const go = (url, hash, cookies = []) => {
  const headers = new Headers({ Location: `${url.origin}/#${hash}`, 'Cache-Control': 'no-store' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
};

export const googleReady = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

export async function startGoogle(request, env, url) {
  if (!googleReady(env)) return go(url, 'signin-failed');
  const link = url.searchParams.has('link') ? (await currentUser(request, env))?.id : undefined;
  if (url.searchParams.has('link') && !link) return go(url, 'signin-failed');
  const flow = { state: random(), nonce: random(), verifier: random(), link, ask: url.searchParams.get('next') === 'ask' };
  const to = new URL(env.GOOGLE_AUTH_URL ?? 'https://accounts.google.com/o/oauth2/v2/auth');
  to.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: `${url.origin}/auth/callback`, response_type: 'code',
    scope: 'openid', // only an anonymous account number: no name, email or photo
    state: flow.state, nonce: flow.nonce, code_challenge_method: 'S256',
    code_challenge: b64(await crypto.subtle.digest('SHA-256', bytes(flow.verifier))), prompt: 'select_account',
  });
  return new Response(null, { status: 302, headers: { Location: to.href, 'Cache-Control': 'no-store',
    // Lax, because Google's redirect back to us is a cross-site visit.
    'Set-Cookie': setCookie(url, 'google_flow', await seal(env, 'google-flow', flow, 10), 600, 'Lax') } });
}

export async function finishGoogle(request, env, url) {
  const clear = setCookie(url, 'google_flow', '', 0, 'Lax');
  const flow = await open(env, 'google-flow', readCookie(request, 'google_flow'));
  const code = url.searchParams.get('code');
  if (!flow || !code || !(await same(url.searchParams.get('state') ?? '', flow.state))) return go(url, 'signin-failed', [clear]);

  const res = await fetch(env.GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${url.origin}/auth/callback`, grant_type: 'authorization_code', code_verifier: flow.verifier }),
  });
  if (!res.ok) { console.error('Google token exchange failed', res.status); return go(url, 'signin-failed', [clear]); }
  // Received straight from Google over TLS, so the claims are checked but not the signature.
  const claims = JSON.parse(text(unb64((await res.json()).id_token.split('.')[1])));
  const valid = ['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) && claims.aud === env.GOOGLE_CLIENT_ID
    && claims.exp * 1000 > Date.now() && claims.nonce === flow.nonce && typeof claims.sub === 'string' && claims.sub;
  if (!valid) return go(url, 'signin-failed', [clear]);

  const existing = await env.DB.prepare('SELECT id FROM users WHERE google_sub = ?').bind(claims.sub).first();
  if (flow.link) {
    if (existing && existing.id !== flow.link) return go(url, 'link-taken', [clear]);
    // The session is Strict and not sent here, so the signed flow cookie says who started linking.
    await env.DB.prepare('UPDATE users SET google_sub = ? WHERE id = ?').bind(claims.sub, flow.link).run();
    return go(url, 'connect', [clear]);
  }
  if (existing) return go(url, flow.ask ? 'ask' : 'overview', [clear, await sessionCookie(env, url, existing.id)]);
  if (env.SIGNUPS !== 'open') return go(url, 'closed', [clear]);
  return go(url, 'welcome', [clear, setCookie(url, 'signup', await seal(env, 'signup', { sub: claims.sub }, 30), 1800)]);
}

/** Creates the account once the person has agreed. Returns the user id, or null if the sign-up expired. */
export async function finishSignup(request, env) {
  const pending = await open(env, 'signup', readCookie(request, 'signup'));
  if (!pending || env.SIGNUPS !== 'open') return null;
  const now = new Date().toISOString();
  await env.DB.prepare('INSERT OR IGNORE INTO users (google_sub, agreed_at, created_at) VALUES (?, ?, ?)').bind(pending.sub, now, now).run();
  return (await env.DB.prepare('SELECT id FROM users WHERE google_sub = ?').bind(pending.sub).first()).id;
}
