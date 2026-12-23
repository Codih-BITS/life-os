// Small helpers every request handler uses.
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const bad = (message) => { throw new HttpError(400, message); };
export const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

export async function body(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) bad('Expected JSON.');
  const data = await request.json().catch(() => bad('Invalid JSON.'));
  return data && typeof data === 'object' ? data : bad('Invalid JSON.');
}
export const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function limit(env, key) {
  const { success } = await env.LIMITER.limit({ key });
  if (!success) throw new HttpError(429, 'Too many requests. Wait a minute and try again.');
}
