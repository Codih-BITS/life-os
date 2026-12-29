// The app's own API. Every query is limited to the person who is logged in.
import { addDays, IST_OFFSET, nextTime, toDay, validDay } from '../public/shared/dates.js';
import { regular } from '../public/shared/regular.js';
import { lookBack } from '../public/shared/week.js';
import { AREAS, CATEGORIES, CONFIDENCE, WRITTEN } from '../public/shared/categories.js';
import { answer } from './answer.js';
import { calendarKey, finishSignup, googleReady, ingestToken, OWNER, same, sessionCookie, sessionUser, setCookie } from './auth.js';
import { syncFeed } from './calendar.js';
import { newDocument, parts, removeMemory } from './documents.js';
import { bad, body, HttpError, json, limit, str } from './http.js';
import { derived, embedMissing, fromText, importItems, openMemory, resurfaced, searchMemories } from './memory.js';
import { parseBalance } from './parse.js';
import { keepPicture, newPicture, picture } from './pictures.js';
import { pushAddress, pushKey } from './push.js';
import { readMore } from './reading.js';
import { testReminder } from './reminders.js';

const TABLES = ['deadlines', 'todos', 'suggestions', 'transactions', 'captures', 'memories', 'decisions', 'feeds'];
const MAX_ROWS = { deadlines: 2000, todos: 2000, transactions: 20000, memories: 3000, decisions: 1000 };

async function login(request, env, url) {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  const since = new Date(Date.now() - 15 * 60000).toISOString();
  const { n } = await env.DB.prepare('SELECT COUNT(*) n FROM login_failures WHERE ip = ? AND at > ?').bind(ip, since).first();
  if (n >= 10) throw new HttpError(429, 'Too many wrong passwords. Try again in 15 minutes.');
  const { password } = await body(request);
  if (typeof password !== 'string' || !(await same(password, env.APP_PASSWORD))) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM login_failures WHERE at <= ?').bind(since),
      env.DB.prepare('INSERT INTO login_failures (ip, at) VALUES (?, ?)').bind(ip, new Date().toISOString()),
    ]);
    throw new HttpError(401, 'That password is not right.');
  }
  return json({ ok: true }, 200, { 'Set-Cookie': await sessionCookie(env, url, OWNER) });
}

// ---------- what each form may contain ----------

function deadlineFields(b) {
  const title = str(b.title, 200) || bad('Give the deadline a name.');
  if (!validDay(b.due_day)) bad('Pick a date.');
  if (b.due_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.due_time)) bad('That time is not valid.');
  const repeats = b.repeats || '';
  if (!['', 'week', 'month'].includes(repeats)) bad('Unknown repeat.');
  return [title, b.due_day, b.due_time || null, str(b.notes, 2000), repeats];
}

function txFields(b) {
  if (!Number.isSafeInteger(b.amount) || b.amount <= 0) bad('Enter an amount above zero.');
  if (b.direction !== 'out' && b.direction !== 'in') bad('Choose spent or received.');
  if (!validDay(b.day)) bad('Pick a date.');
  const category = b.direction === 'in' ? null : b.category || null;
  if (category && !CATEGORIES.includes(category)) bad('Unknown category.');
  return [b.amount, b.direction, str(b.payee, 80), category, str(b.note, 200), b.day];
}

function decisionFields(b) {
  // Without a prediction, this is a decision still being thought over, and review_day is when to decide by. A prediction may also stand on its own, without a choice.
  const choice = str(b.choice, 300), prediction = str(b.prediction, 1000) || (choice ? bad('Write what you expect to happen.') : '');
  const title = str(b.title, 200) || prediction.slice(0, 200) || bad('Write what you are deciding.');
  if (!validDay(b.review_day)) bad('Pick a date.');
  const confidence = prediction ? b.confidence : CONFIDENCE[0];
  if (!CONFIDENCE.includes(confidence)) bad('Pick how sure you are.');
  const area = b.area || '';
  if (area && !AREAS.includes(area)) bad('Unknown area.');
  return [title, str(b.options, 2000), choice, str(b.reason, 2000), prediction, confidence, b.review_day, area];
}

function memoryFields(m) {
  const { tags, search } = derived(m);
  return [m.kind, m.title, m.body, m.url, m.description, tags, search];
}

// ---------- requests ----------

export async function api(request, env, url, ctx) {
  const route = `${request.method} ${url.pathname}`;
  const db = env.DB;
  if (route === 'POST /api/login') return login(request, env, url);
  if (route === 'GET /api/config') return json({ google: googleReady(env), signups: env.SIGNUPS === 'open' });
  if (route === 'POST /api/signup') {
    if ((await body(request)).agree !== true) bad('Please confirm both points to continue.');
    const id = await finishSignup(request, env);
    if (!id) bad('This sign-up has expired. Go back and sign in with Google again.');
    const res = json({ ok: true }, 200, { 'Set-Cookie': await sessionCookie(env, url, id) });
    res.headers.append('Set-Cookie', setCookie(url, 'signup', '', 0));
    return res;
  }

  const uid = await sessionUser(request, env); // every query below must be limited to this person
  if (!uid) throw new HttpError(401, 'Please log in.');
  await limit(env, 'user:' + uid);
  const leave = { 'Set-Cookie': setCookie(url, 'session', '', 0), 'Clear-Site-Data': '"cache"' }; // the browser forgets pictures too
  if (route === 'POST /api/logout') return json({ ok: true }, 200, leave);
  if (route === 'GET /api/state') return state(db, url, uid);
  const user = await db.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first();
  if (!user) throw new HttpError(401, 'Please log in.');
  if (route === 'GET /api/connections') {
    return json({ token: await ingestToken(env, user), owner: uid === OWNER, linked: !!user.google_sub, google: googleReady(env), pushKey: pushKey(env), remindHour: user.remind_hour,
      calendar: `${url.origin}/calendar/${await calendarKey(env, user)}.ics`, feeds: (await db.prepare('SELECT id, name, checked_at, problem FROM feeds WHERE user_id = ? ORDER BY id').bind(uid).all()).results });
  }
  if (url.pathname.startsWith('/api/reminders')) return reminders(route, request, env, url, user);
  if (url.pathname.startsWith('/api/feeds')) return feeds(request, env, url, uid);
  if (url.pathname.startsWith('/api/parts')) return parts(request, db, url, uid);
  if (url.pathname.startsWith('/api/pictures/')) return picture(request, db, url, uid);
  if (route === 'POST /api/answer') return answer(request, env, uid);
  if (route === 'PATCH /api/settings') {
    const { budget, weeklyLimit } = await body(request);
    for (const v of [budget, weeklyLimit]) if (v !== null && !(Number.isSafeInteger(v) && v > 0 && v <= 1e11)) bad('Enter an amount above zero, or leave it empty.');
    await db.prepare('UPDATE users SET budget = ?, weekly_limit = ? WHERE id = ?').bind(budget, weeklyLimit, uid).run();
    return json({ ok: true });
  }
  if (route === 'POST /api/memories/import') {
    const { items } = await body(request);
    if (!Array.isArray(items) || items.length > 200) bad('Send up to 200 things at a time.');
    const { n } = await db.prepare('SELECT COUNT(*) n FROM memories WHERE user_id = ?').bind(uid).first(), room = Math.max(0, MAX_ROWS.memories - n);
    const added = await importItems(db, uid, items.slice(0, room));
    return json({ added, room: room - added }); // sending nothing is a way to ask how much room there is
  }
  if (route === 'POST /api/memories/index') return json({ left: await readMore(env, uid) });
  if (route === 'POST /api/token') {
    await db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').bind(uid).run();
    return json({ ok: true });
  }
  if (route === 'GET /api/export') return exportData(db, uid);
  if (route === 'POST /api/restore') return restore(request, db, uid);
  if (route === 'DELETE /api/account') {
    if (uid === OWNER) bad('The owner account cannot be deleted here.');
    await db.batch([...TABLES.concat('push_subscriptions', 'parts', 'pictures').map((t) => db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(uid)), db.prepare('DELETE FROM users WHERE id = ?').bind(uid)]);
    return json({ ok: true }, 200, leave);
  }

  const m = /^\/api\/(deadlines|todos|transactions|suggestions|memories|decisions)(?:\/(\d+))?$/.exec(url.pathname);
  if (!m) throw new HttpError(404, 'Not found.');
  const [, kind, id] = m;
  const now = new Date();
  const done = (result) => {
    if (id && !result.meta.changes) throw new HttpError(404, 'That item no longer exists.');
    return json({ ok: true });
  };

  if (request.method === 'DELETE' && id && kind !== 'suggestions') {
    // Something deleted here must not come back the next time its calendar is read.
    if (kind === 'deadlines') await db.prepare(`UPDATE feeds SET skip = json_insert(skip, '$[#]', d.feed_uid) FROM (SELECT feed_id, feed_uid FROM deadlines WHERE id = ?1 AND user_id = ?2 AND feed_id IS NOT NULL) d
      WHERE feeds.id = d.feed_id AND feeds.user_id = ?2`).bind(id, uid).run();
    return done(kind === 'memories' ? await removeMemory(db, uid, id) : await db.prepare(`DELETE FROM ${kind} WHERE id = ? AND user_id = ?`).bind(id, uid).run());
  }
  if (request.method === 'POST' && !id && MAX_ROWS[kind]) {
    const { n } = await db.prepare(`SELECT COUNT(*) n FROM ${kind} WHERE user_id = ?`).bind(uid).first();
    if (n >= MAX_ROWS[kind]) bad('This list is full. Delete something first.');
  }

  if (kind === 'deadlines') {
    if (request.method === 'POST' && !id) {
      return done(await db.prepare('INSERT INTO deadlines (title, due_day, due_time, notes, repeats, created_at, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(...deadlineFields(await body(request)), now.toISOString(), uid).run());
    }
    if (request.method === 'PATCH' && id) {
      const b = await body(request);
      if (typeof b.done === 'boolean') {
        const change = db.prepare('UPDATE deadlines SET done_at = ? WHERE id = ? AND user_id = ?').bind(b.done ? now.toISOString() : null, id, uid);
        const d = await db.prepare("SELECT due_day, repeats FROM deadlines WHERE id = ? AND user_id = ? AND repeats <> ''").bind(id, uid).first();
        if (!d) return done(await change.run());
        // Finishing a repeating deadline lines up the next one. Undoing takes it away again.
        const follow = b.done ? db.prepare(`INSERT INTO deadlines (title, due_day, due_time, notes, repeats, from_id, created_at, user_id)
            SELECT title, ?1, due_time, notes, repeats, id, ?2, user_id FROM deadlines WHERE id = ?3 AND NOT EXISTS (SELECT 1 FROM deadlines WHERE from_id = ?3)`)
          .bind(nextTime(d.due_day, d.repeats, toDay(now)), now.toISOString(), id) : db.prepare('DELETE FROM deadlines WHERE from_id = ? AND user_id = ? AND done_at IS NULL').bind(id, uid);
        return done((await db.batch([change, follow]))[0]);
      }
      // A new date or time deserves a new reminder.
      return done(await db.prepare(`UPDATE deadlines SET title = ?1, nudged = CASE WHEN due_day = ?2 AND due_time IS ?3 THEN nudged ELSE 0 END,
        due_day = ?2, due_time = ?3, notes = ?4, repeats = ?5 WHERE id = ?6 AND user_id = ?7`).bind(...deadlineFields(b), id, uid).run());
    }
  }

  if (kind === 'todos') {
    if (request.method === 'POST' && !id) {
      const title = str((await body(request)).title, 200) || bad('Write the task first.');
      return done(await db.prepare('INSERT INTO todos (title, created_at, user_id) VALUES (?, ?, ?)').bind(title, now.toISOString(), uid).run());
    }
    if (request.method === 'PATCH' && id) {
      const b = await body(request);
      if (typeof b.done === 'boolean') return done(await db.prepare('UPDATE todos SET done_at = ? WHERE id = ? AND user_id = ?').bind(b.done ? now.toISOString() : null, id, uid).run());
      if (typeof b.starred === 'boolean') return done(await db.prepare('UPDATE todos SET starred = ? WHERE id = ? AND user_id = ?').bind(b.starred ? 1 : 0, id, uid).run());
      if (b.due_day) { // something with a date belongs with the deadlines
        const [moved] = await db.batch([
          db.prepare('INSERT INTO deadlines (title, due_day, due_time, notes, repeats, created_at, user_id) SELECT ?, ?, ?, ?, ?, created_at, user_id FROM todos WHERE id = ? AND user_id = ?').bind(...deadlineFields(b), id, uid),
          db.prepare('DELETE FROM todos WHERE id = ? AND user_id = ?').bind(id, uid),
        ]);
        return done(moved);
      }
      const title = str(b.title, 200) || bad('Write the task first.');
      return done(await db.prepare('UPDATE todos SET title = ? WHERE id = ? AND user_id = ?').bind(title, id, uid).run());
    }
  }

  if (kind === 'transactions') {
    if (request.method === 'POST' && !id) {
      const b = await body(request);
      if (!('capture' in b)) {
        return done(await db.prepare(`INSERT INTO transactions (amount, direction, payee, category, note, day, at, user_id, source)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual')`).bind(...txFields(b), now.toISOString(), uid).run());
      }
      // The answer to "How much did you pay?". Only a question still open can be answered, so a double tap cannot add it twice.
      const open = "WHERE id = ? AND user_id = ? AND status = 'ask'", which = [Number(b.capture) || 0, uid];
      const answer = db.prepare(`UPDATE captures SET status = ? ${open}`).bind(b.none ? 'balance' : 'payment', ...which);
      const [first] = await db.batch(b.none ? [answer] : [db.prepare(`INSERT INTO transactions (amount, direction, payee, category, note, day, at, user_id, source)
        SELECT ?, ?, ?, ?, ?, ?, created_at, user_id, 'manual' FROM captures ${open}`).bind(...txFields(b), ...which), answer]);
      if (!first.meta.changes) throw new HttpError(404, 'This was already answered.');
      return json({ ok: true });
    }
    if (request.method === 'PATCH' && id) {
      const b = await body(request);
      if ('label' in b) { // from a button on the notification
        if (!CATEGORIES.includes(b.label)) bad('Unknown category.');
        return done(await db.prepare("UPDATE transactions SET category = ? WHERE id = ? AND user_id = ? AND direction = 'out'").bind(b.label, id, uid).run());
      }
      return done(await db.prepare('UPDATE transactions SET amount = ?, direction = ?, payee = ?, category = ?, note = ?, day = ? WHERE id = ? AND user_id = ?')
        .bind(...txFields(b), id, uid).run());
    }
  }

  if (kind === 'memories') {
    if (request.method === 'GET' && !id) {
      const get = (key, max) => str(url.searchParams.get(key), max), quick = url.searchParams.has('quick');
      if (!quick) ctx.waitUntil(embedMissing(env, uid));
      return json(await searchMemories(env, uid, { q: get('q', 500), kind: get('kind', 20), tag: get('tag', 30), before: Number(get('before', 15)) || 0, quick }));
    }
    if (request.method === 'GET') {
      const found = await openMemory(env, uid, Number(id));
      if (!found) throw new HttpError(404, 'That item no longer exists.');
      return json(found);
    }
    if (request.method === 'POST' && !id) {
      const b = await body(request);
      const item = b.picture ? await newPicture(db, uid, b) : b.unit ? await newDocument(db, uid, b) : fromText(str(b.text, 20000) || bad('Write something to save.'), { kind: b.kind, title: str(b.title, 200) });
      if (item.url && !item.body) {
        const seen = await db.prepare('SELECT title FROM memories WHERE user_id = ? AND url = ?').bind(uid, item.url).first();
        if (seen) bad(`You already saved this link: ${seen.title}`);
      }
      const [{ meta }] = await db.batch([db.prepare('INSERT INTO memories (kind, title, body, url, description, tags, search, created_at, page_due, unit, picture, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(...memoryFields(item), now.toISOString(), item.due, item.unit ?? '', item.picture ?? '', uid), ...(item.files ? [keepPicture(db, uid, item.files)] : [])]);
      ctx.waitUntil(embedMissing(env, uid));
      return json({ ok: true, id: meta.last_row_id, reading: item.due === 1 });
    }
    if (request.method === 'PATCH' && id) {
      const b = await body(request);
      if (typeof b.pinned === 'boolean') return done(await db.prepare('UPDATE memories SET pinned = ? WHERE id = ? AND user_id = ?').bind(b.pinned ? 1 : 0, id, uid).run());
      const old = await db.prepare('SELECT url, description, unit, picture FROM memories WHERE id = ? AND user_id = ?').bind(id, uid).first();
      if (!old) throw new HttpError(404, 'That item no longer exists.');
      const kind = old.picture ? 'Picture' : WRITTEN.includes(b.kind) ? b.kind : bad('Unknown type.');
      const fields = memoryFields({ ...old, kind, title: str(b.title, 200) || bad('Give it a title.'), body: str(b.body, 20000) });
      const result = await db.prepare('UPDATE memories SET kind = ?, title = ?, body = ?, url = ?, description = ?, tags = ?, search = ?, embedding = NULL WHERE id = ? AND user_id = ?').bind(...fields, id, uid).run();
      ctx.waitUntil(embedMissing(env, uid));
      return done(result);
    }
  }

  if (kind === 'decisions') {
    if (request.method === 'POST' && !id) {
      return done(await db.prepare(`INSERT INTO decisions (title, options, choice, reason, prediction, confidence, review_day, area, created_at, user_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(...decisionFields(await body(request)), now.toISOString(), uid).run());
    }
    if (request.method === 'PATCH' && id) {
      const b = await body(request);
      if ('postpone' in b) {
        if (!validDay(b.postpone)) bad('Pick a date to check back.');
        return done(await db.prepare('UPDATE decisions SET review_day = ? WHERE id = ? AND user_id = ? AND correct IS NULL').bind(b.postpone, id, uid).run());
      }
      if ('correct' in b) {
        if (typeof b.correct !== 'boolean') bad('Say whether your prediction came true.');
        return done(await db.prepare('UPDATE decisions SET outcome = ?, lesson = ?, correct = ?, reviewed_at = ? WHERE id = ? AND user_id = ? AND prediction <> \'\'')
          .bind(str(b.outcome, 2000), str(b.lesson, 2000), b.correct ? 1 : 0, now.toISOString(), id, uid).run());
      }
      // Once the outcome is known the prediction is locked, so hindsight cannot rewrite it.
      return done(await db.prepare(`UPDATE decisions SET title = ?, options = ?, choice = ?, reason = ?, prediction = ?, confidence = ?, review_day = ?, area = ?
        WHERE id = ? AND user_id = ? AND correct IS NULL`).bind(...decisionFields(b), id, uid).run());
    }
  }

  if (kind === 'suggestions' && request.method === 'POST' && id) {
    const b = await body(request);
    if (!b.accept) return done(await db.prepare("UPDATE suggestions SET status = 'dismissed' WHERE id = ? AND user_id = ? AND status = 'pending'").bind(id, uid).run());
    // Insert reads from the pending row, so a double tap cannot create two deadlines.
    const [inserted] = await db.batch([
      db.prepare(`INSERT INTO deadlines (title, due_day, due_time, notes, repeats, link, created_at, user_id)
        SELECT ?, ?, ?, ?, ?, link, ?, user_id FROM suggestions WHERE id = ? AND user_id = ? AND status = 'pending'`).bind(...deadlineFields(b), now.toISOString(), id, uid),
      db.prepare("UPDATE suggestions SET status = 'accepted' WHERE id = ? AND user_id = ?").bind(id, uid),
    ]);
    return done(inserted);
  }
  throw new HttpError(405, 'Not allowed.');
}

/** Turning reminders on, off, and trying them. */
async function reminders(route, request, env, url, { id: uid, remind_hour }) {
  const db = env.DB, b = await body(request);
  if (route === 'DELETE /api/reminders') {
    await db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').bind(uid, str(b.endpoint, 1000)).run();
    return json({ ok: true });
  }
  if (route === 'POST /api/reminders/test') {
    if (!(await testReminder(env, uid, str(b.endpoint, 1000)))) bad('The test could not be sent. Turn reminders off and on again.');
    return json({ ok: true });
  }
  if (route === 'POST /api/reminders/hour') {
    if (b.hour !== null && !(Number.isInteger(b.hour) && b.hour >= 0 && b.hour <= 23)) bad('Pick a time.');
    await setHour(db, uid, b.hour);
    return json({ ok: true });
  }
  if (route !== 'POST /api/reminders') throw new HttpError(405, 'Not allowed.');
  const { endpoint, keys } = b.subscription ?? {};
  const key = (v, length) => typeof v === 'string' && new RegExp(`^[\\w-]{${length}}=*$`).test(v);
  if (!pushAddress(env, endpoint) || !key(keys?.p256dh, 87) || !key(keys?.auth, 22)) bad('This browser cannot receive reminders.');
  await db.batch([
    // A browser that changes hands belongs to whoever turned reminders on last.
    db.prepare(`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, site, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`)
      .bind(uid, endpoint, keys.p256dh, keys.auth, url.origin, new Date().toISOString()),
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?1 AND id NOT IN (SELECT id FROM push_subscriptions WHERE user_id = ?1 ORDER BY id DESC LIMIT 10)').bind(uid),
  ]);
  if (b.first && remind_hour === null) await setHour(db, uid, 8);
  return json({ ok: true });
}

/** Calendar links: adding, checking now, and removing one. */
async function feeds(request, env, url, uid) {
  const db = env.DB, id = Number(/^\/api\/feeds\/(\d+)$/.exec(url.pathname)?.[1] ?? 0);
  if (request.method === 'POST' && !id) {
    const link = str((await body(request)).url, 1000).replace(/^webcals?:\/\//i, 'https://');
    if (!URL.canParse(link) || new URL(link).protocol !== (env.TEST_PUSH_HOST && link.startsWith('http://localhost') ? 'http:' : 'https:')) bad('Paste the whole link, starting with https://');
    if (new URL(link).host === url.host) bad('That is LIFE OS’s own calendar. Use the link from your college site.');
    const { n } = await db.prepare('SELECT COUNT(*) n FROM feeds WHERE user_id = ?').bind(uid).first();
    if (n >= 5) bad('You can add up to 5 calendars.');
    const feed = await db.prepare("INSERT OR IGNORE INTO feeds (user_id, url, name, created_at) VALUES (?, ?, ?, ?) RETURNING *").bind(uid, link, new URL(link).hostname, new Date().toISOString()).first();
    if (!feed) bad('You already added this calendar.');
    try { return json(await syncFeed(env, feed)); } catch (e) {
      await db.prepare('DELETE FROM feeds WHERE id = ?').bind(feed.id).run(); // a link that never worked is not worth keeping
      throw e;
    }
  }
  const feed = id && await db.prepare('SELECT * FROM feeds WHERE id = ? AND user_id = ?').bind(id, uid).first();
  if (!feed) throw new HttpError(404, 'That calendar no longer exists.');
  if (request.method === 'POST') return json(await syncFeed(env, feed));
  if (request.method === 'DELETE') {
    // What is already finished stays as a record.
    await db.batch([db.prepare('DELETE FROM deadlines WHERE feed_id = ? AND user_id = ? AND done_at IS NULL').bind(id, uid), db.prepare('DELETE FROM feeds WHERE id = ? AND user_id = ?').bind(id, uid)]);
    return json({ ok: true });
  }
  throw new HttpError(405, 'Not allowed.');
}

/** If that hour has already passed, the first summary comes tomorrow. */
function setHour(db, uid, hour) {
  const now = new Date(Date.now() + IST_OFFSET).toISOString();
  return db.prepare('UPDATE users SET remind_hour = ?1, reminded_day = CASE WHEN ?1 <= ?2 THEN ?3 ELSE NULL END WHERE id = ?4').bind(hour, Number(now.slice(11, 13)), now.slice(0, 10), uid).run();
}
/** A time as the app saves it, like 2026-12-29T15:05:28.000Z, or null when there is none. */
const when = (v) => (v == null ? null : typeof v === 'string' && !isNaN(Date.parse(v)) ? v : bad('A date in the file is not valid.'));

/** How each kind of data is checked when a copy is put back, and which columns show that it is already there. */
const RESTORE = {
  todos: {
    same: ['title', 'created_at'],
    row: (r) => ({ title: str(r.title, 200) || bad('A to-do in the file has no name.'), starred: r.starred ? 1 : 0, done_at: when(r.done_at), created_at: when(r.created_at) ?? bad('A to-do in the file has no date.') }),
  },
  deadlines: {
        same: ['title', 'created_at', 'due_day', 'due_time'], // a calendar can bring several with one name at the same moment
    row: (r) => {
      const [title, due_day, due_time, notes, repeats] = deadlineFields(r);
      return { title, due_day, due_time, notes, repeats, link: str(r.link, 2000) || null, done_at: when(r.done_at), created_at: when(r.created_at) ?? bad('A deadline in the file has no date.') };
    },
  },
  transactions: {
    same: ['at', 'amount', 'direction'],
    row: (r) => {
      const [amount, direction, payee, category, note, day] = txFields(r);
      return { amount, direction, payee, category, note, day, at: when(r.at) ?? bad('A payment in the file has no time.'), source: str(r.source, 20) || 'manual', ref: str(r.ref, 200) || null };
    },
  },
  decisions: {
    same: ['title', 'created_at'],
    row: (r) => {
      const [title, options, choice, reason, prediction, confidence, review_day, area] = decisionFields(r);
      return { title, options, choice, reason, prediction, confidence, review_day, area, outcome: str(r.outcome, 2000), lesson: str(r.lesson, 2000),
        correct: r.correct === 1 || r.correct === 0 ? r.correct : null, reviewed_at: when(r.reviewed_at), created_at: when(r.created_at) ?? bad('A decision in the file has no date.') };
    },
  },
};

/** Puts back rows from a downloaded copy. Only adds: a row that is already there is skipped, and every row gets a new id. */
async function restore(request, db, uid) {
  const { table, rows, check } = await body(request);
  const kind = Object.hasOwn(RESTORE, table) ? RESTORE[table] : bad('This kind of data cannot be put back yet.');
  if (!Array.isArray(rows) || rows.length > 100) bad('Send up to 100 things at a time.');
  // Check every row first, so that a damaged file changes nothing.
  const checked = rows.map((r) => kind.row(r && typeof r === 'object' ? r : {}));
   const { n: have } = await db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE user_id = ?`).bind(uid).first(), room = Math.max(0, MAX_ROWS[table] - have);
  if (!checked.length) return json(check ? { new: 0, room } : { added: 0 });
  if (!check && !room) bad('This list is full. Delete something first.');
  const results = await db.batch(checked.map((r) => {
    const cols = Object.keys(r), me = cols.length + 1;
        const missing = `NOT EXISTS (SELECT 1 FROM ${table} WHERE user_id = ?${me} AND ${kind.same.map((c) => `${c} IS ?${cols.indexOf(c) + 1}`).join(' AND ')})`;
    // With check, only count what would be added.
    return db.prepare(check ? `SELECT ${missing} AS new` : `INSERT OR IGNORE INTO ${table} (${cols.join(', ')}, user_id) SELECT ${cols.map((_, i) => '?' + (i + 1)).join(', ')}, ?${me} WHERE ${missing}`)
      .bind(...Object.values(r), uid);
  }));
  const n = results.reduce((sum, r) => sum + (check ? r.results[0].new : r.meta.changes), 0);
   return json(check ? { new: n, room } : { added: n });
}

async function exportData(db, uid) {
  const results = await db.batch(TABLES.map((t) => db.prepare(`SELECT * FROM ${t} WHERE user_id = ?`).bind(uid)));
  const data = Object.fromEntries(TABLES.map((t, i) => [t, results[i].results.map(({ embedding, search, user_id, ...row }) => row)]));
  return json({ exported_at: new Date().toISOString(), amounts_are_in: 'paise', ...data }, 200, { 'Content-Disposition': 'attachment; filename="life-os-data.json"' });
}

/** Everything the pages show, in a single trip to the database because the app waits for this to open. */
async function state(db, url, uid) {
  const today = toDay(new Date()), monday = lookBack(today);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(url.searchParams.get('month') ?? '') ? url.searchParams.get('month') : today.slice(0, 7);
  const recent = new Date(Date.now() - 30 * 864e5).toISOString();
  const before = new Date(month + '-01T00:00:00Z');
  before.setUTCMonth(before.getUTCMonth() - 1);
  const previousMonth = before.toISOString().slice(0, 7);
  // Part-way through a month, compare with the same number of days of the last one.
  const upTo = month === today.slice(0, 7) ? today.slice(8) : '31';
  const yearAgo = new Date(today.slice(0, 7) + '-01T00:00:00Z');
  yearAgo.setUTCMonth(yearAgo.getUTCMonth() - 11);
  const [users, old, deadlines, suggestions, transactions, unlabelled, habits, captures, last, todos, decisions, previous, balance, devices, year, often, unknown, ...week] = await db.batch([
    db.prepare('SELECT budget, weekly_limit FROM users WHERE id = ?').bind(uid),
    resurfaced(db, uid, today),
    db.prepare('SELECT * FROM deadlines WHERE user_id = ? AND (done_at IS NULL OR done_at > ?) ORDER BY due_day, due_time IS NULL, due_time').bind(uid, recent),
    db.prepare("SELECT * FROM suggestions WHERE user_id = ? AND status = 'pending' AND due_day >= ? ORDER BY due_day LIMIT 50").bind(uid, today),
    db.prepare("SELECT * FROM transactions WHERE user_id = ? AND day BETWEEN ? AND ? ORDER BY day DESC, at DESC").bind(uid, `${month}-01`, `${month}-31`),
    db.prepare("SELECT * FROM transactions WHERE user_id = ? AND direction = 'out' AND category IS NULL ORDER BY at DESC LIMIT 50").bind(uid),
    // SQLite returns the category from the row holding MAX(at): the last label used for each payee.
    db.prepare("SELECT payee, category, MAX(at) at FROM transactions WHERE user_id = ? AND category IS NOT NULL AND payee <> '' GROUP BY payee").bind(uid),
    db.prepare("SELECT id, raw, created_at FROM captures WHERE user_id = ? AND status = 'unread' AND created_at > ? ORDER BY id DESC LIMIT 30").bind(uid, recent),
    db.prepare('SELECT MAX(created_at) at FROM captures WHERE user_id = ?').bind(uid),
    db.prepare('SELECT * FROM todos WHERE user_id = ? AND (done_at IS NULL OR done_at > ?) ORDER BY starred DESC, id DESC').bind(uid, recent),
    db.prepare('SELECT * FROM decisions WHERE user_id = ? ORDER BY id DESC LIMIT 1000').bind(uid),
    db.prepare("SELECT COALESCE(SUM(amount), 0) total FROM transactions WHERE user_id = ? AND direction = 'out' AND day BETWEEN ? AND ?").bind(uid, `${previousMonth}-01`, `${previousMonth}-${upTo}`),
    db.prepare("SELECT raw, created_at FROM captures WHERE user_id = ? AND raw LIKE '%left this week%' AND created_at > ? ORDER BY id DESC LIMIT 1").bind(uid, new Date(Date.now() - 7 * 864e5).toISOString()),
    db.prepare('SELECT COUNT(*) n FROM push_subscriptions WHERE user_id = ?').bind(uid),
    db.prepare("SELECT substr(day, 1, 7) month, SUM(amount) spent FROM transactions WHERE user_id = ? AND day >= ? AND direction = 'out' GROUP BY 1 ORDER BY 1").bind(uid, yearAgo.toISOString().slice(0, 10)),
    // Only what could be regular: a name paid 3 to 30 times in 6 months. FamPay does not say who was paid, so there the note is the name.
    db.prepare(`SELECT name, category, amount, day FROM (SELECT *, COUNT(*) OVER (PARTITION BY lower(name)) n FROM
      (SELECT CASE payee WHEN '' THEN note ELSE payee END name, category, amount, day FROM transactions WHERE user_id = ? AND direction = 'out' AND day > ?)
      WHERE name <> '' OR category = 'Subscriptions') WHERE n BETWEEN 3 AND 30 ORDER BY day DESC LIMIT 2000`).bind(uid, addDays(today, -183)),
    db.prepare("SELECT id, created_at at FROM captures WHERE user_id = ? AND status = 'ask' AND created_at > ? ORDER BY id DESC LIMIT 3").bind(uid, new Date(Date.now() - 7 * 864e5).toISOString()),
    ...(monday ? [db.prepare("SELECT day, category, SUM(amount) spent FROM transactions WHERE user_id = ? AND direction = 'out' AND day BETWEEN ? AND ? GROUP BY day, category").bind(uid, addDays(monday, -7), addDays(monday, 6)),
      db.prepare('SELECT COUNT(*) n FROM memories WHERE user_id = ? AND created_at BETWEEN ? AND ?').bind(uid, ...[0, 7].map((n) => new Date(Date.parse(addDays(monday, n)) - IST_OFFSET).toISOString()))] : []),
  ]);
  const [user] = users.results;
  if (!user) throw new HttpError(401, 'Please log in.');
  return json({
    today, month, previousMonth, previousSpent: previous.results[0].total, budget: user.budget, weeklyLimit: user.weekly_limit,
    balance: balance.results.length ? { amount: parseBalance(balance.results[0].raw), at: balance.results[0].created_at } : null,
    year: year.results, regular: regular(often.results, today), week: monday && { monday, spending: week[0].results, saved: week[1].results[0].n }, resurface: old.results[0] ?? null,
    deadlines: deadlines.results, todos: todos.results, decisions: decisions.results, suggestions: suggestions.results,
    transactions: transactions.results, unlabelled: unlabelled.results, unknown: unknown.results,
    habits: Object.fromEntries(habits.results.map((r) => [r.payee, r.category])),
    unread: captures.results, lastCapture: last.results[0].at, reminders: devices.results[0].n > 0,
  });
}
