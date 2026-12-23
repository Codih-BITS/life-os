// Takes in what was saved, so that it can be found by description: the pages behind links, pictures, and then the meaning of everything.
import { embedMissing, readPages } from './memory.js';
import { readPicture } from './pictures.js';

/** One step for one person. Returns how much is left to do. */
export const readMore = async (env, uid) => await embedMissing(env, uid) || await readPages(env, uid) || await readPicture(env, uid) || 0;

/** Runs by the clock, for someone who closed the app while what they brought in was still being read. */
export async function readSome(env) {
  const next = await env.DB.prepare(`SELECT user_id FROM (SELECT user_id FROM memories WHERE page_due = 1 UNION SELECT user_id FROM memories WHERE embedding IS NULL
    UNION SELECT user_id FROM parts WHERE embedding IS NULL) ORDER BY random() LIMIT 1`).first();
  if (!next) return;
  await readPages(env, next.user_id);
  await readPicture(env, next.user_id);
  if (await embedMissing(env, next.user_id)) await embedMissing(env, next.user_id);
}
