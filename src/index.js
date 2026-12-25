// Where every request arrives, and the clock that sends reminders. The app's own files are served from public/ before this runs.
import { api } from './api.js';
import { calendarUser, finishGoogle, startGoogle } from './auth.js';
import { calendarFile, syncNext } from './calendar.js';
import { HttpError, json, limit } from './http.js';
import { forgetOld, ingest } from './ingest.js';
import { readSome } from './reading.js';
import { remind } from './reminders.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      // Never run with missing secrets: an unset password must not match an empty one.
      if (!env.APP_PASSWORD || !env.SESSION_SECRET || !env.INGEST_TOKEN) throw new HttpError(503, 'Setup is not finished: run npm run setup.');
      if (url.pathname.startsWith('/auth/')) {
        await limit(env, 'ip:' + (request.headers.get('CF-Connecting-IP') ?? 'local'));
        if (url.pathname === '/auth/google') return await startGoogle(request, env, url);
        if (url.pathname === '/auth/callback') return await finishGoogle(request, env, url);
      }
      if (url.pathname.startsWith('/ingest/')) return await ingest(request, env, url, ctx);
      if (url.pathname.startsWith('/api/')) return await api(request, env, url, ctx);
      const calendar = /^\/calendar\/([\w.-]{1,100})\.ics$/.exec(url.pathname);
      if (calendar) {
        await limit(env, 'ip:' + (request.headers.get('CF-Connecting-IP') ?? 'local'));
        const user = await calendarUser(env, calendar[1]);
        if (!user) throw new HttpError(404, 'This calendar link no longer works.');
        return await calendarFile(env.DB, user.id, url.origin);
      }
      // The service worker normally takes shared files. Without it, at least open the right page.
      if (url.pathname === '/share') return Response.redirect(`${url.origin}/#memory`, 303);
      return new Response('Not found', { status: 404 });
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong on the server.' }, 500);
    }
  },
  async scheduled(event, env) {
    const now = new Date(event.scheduledTime);
    await forgetOld(env.DB, now).catch((e) => console.error('Old messages were not deleted:', e)); // must not stop the reminders
    await syncNext(env, now); // before those, so a reminder uses the latest dates
    await remind(env, now);
    await readSome(env);
  },
};
