// "#exam" in a note is a tag. Shared by the browser and the Worker.
const TAG = /(^|\s)#([\p{L}][\p{L}\p{N}_-]{1,29})(?=$|[\s.,!?;:])/gu;

export const findTags = (text) => [...new Set([...text.matchAll(TAG)].map((m) => m[2].toLowerCase()))].slice(0, 8);
export const stripTags = (text) => text.replace(TAG, '$1').replace(/\s+/g, ' ').trim();

/** What a note is called when nobody gives it a title: its first line, without tags. */
export function titleOf(text) {
  const first = text.trim().split('\n')[0];
  return (stripTags(first) || first).slice(0, 120).trim();
}

/** "Machine Learning" becomes "machine-learning", or '' when nothing usable is left. */
export const asTag = (name) => findTags('#' + name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^[-\d]+|-+$/gu, '').slice(0, 30).replace(/-+$/, ''))[0] ?? '';

// ---------- searching by words ----------

const COMMON = new Set('a an and are about at by did do does explaining explains for from how i in is it me my of on or site some something that the this to video was website what when where which who why with works work'.split(' '));

/** Text as bare lower-case words with a space on both sides of each. Searches look through this form. */
export const asWords = (text) => ` ${(text.toLowerCase().match(/[\p{L}\p{M}\p{N}+#]+/gu) ?? []).map((w) => w.replace(/^#+/, '')).join(' ')} `;

/** The words worth looking for in what someone typed. */
export function searchWords(q) {
  const all = [...new Set(asWords(q).split(' '))].filter((w) => w.length > 1), useful = all.filter((w) => !COMMON.has(w));
  return (useful.length ? useful : all).slice(0, 8);
}

/** What to look for in asWords text, so "stories" finds "story" and "car" does not find "card". */
export function forms(word) {
  if (word.length > 3 && /(?:ies|[^aeiou]y)$/.test(word)) { const stem = word.replace(/(?:ies|y)$/, ''); return [` ${stem}y`, ` ${stem}i`]; }
  if (/^[^aeiouy]*[aeiouy][^aeiouy]ing$/.test(word)) return [` ${word.slice(0, -3)}e`, ` ${word}`]; // coding: code
  if (/.{4}ing$/.test(word)) return [` ${word.slice(0, -3)}`]; // pricing: price, prices
  const one = word.length < 4 || /(?:ss|us|is|news|lens)$/.test(word) ? word : word.replace(/(?<=[xz]|[cs]h|ss)es$|s$/, '');
  return one.length > 4 ? [` ${one}`] : [` ${one} `, ` ${one}${/(?:[xz]|[cs]h|ss)$/.test(one) ? 'es' : 's'} `];
}

/** How many of the words are in the text. */
export function countWords(text, words) {
  const all = asWords(text);
  return words.filter((w) => forms(w).some((f) => all.includes(f))).length;
}
/** A match has more than half of the words. */
export const enough = (words) => Math.floor(words.length / 2) + 1;
export const hasWords = (text, words) => words.length > 0 && countWords(text, words) >= enough(words);

/** Splits text so that every second part is one of the words. */
export function splitAtWords(text, words) {
  if (!words.length) return [text];
  const any = words.flatMap(forms).map((f) => f.trim().replace(/\+/g, '\\+') + (f.endsWith(' ') ? '(?![\\p{L}\\p{M}\\p{N}])' : '[\\p{L}\\p{M}\\p{N}]*'));
  return text.split(new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(${any.join('|')})`, 'giu'));
}
