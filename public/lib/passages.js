// Cuts a document into passages that a search can tell apart, each knowing its page. This happens on the device.

// Characters. Measured with 60 questions on real documents: shorter and longer passages both find the right page less often.
export const MOST = 1800;
const LEAST = 600;

/** pages: the text of each. Returns [{ page, last, text }]: short pages are joined, long ones are cut where a line or a sentence ends. */
export function passages(pages) {
  const out = [];
  pages.forEach((text, i) => {
    const page = i + 1, before = out.at(-1);
    if (before && before.text.length < LEAST && before.text.length + text.length < MOST) {
      if (text) Object.assign(before, { last: page, text: `${before.text}\n\n${text}`.trim() });
      return;
    }
    for (let rest = text; rest;) {
      const end = rest.length > MOST ? cutAt(rest) : rest.length;
      out.push({ page, last: page, text: rest.slice(0, end).trim() });
      rest = rest.slice(end).trim();
    }
  });
  return out;
}

function cutAt(text) {
  const start = text.slice(0, MOST), later = (n) => n > MOST / 2 && n;
  return later(start.lastIndexOf('\n')) || later(Math.max(...['. ', '? ', '! ', '। '].map((x) => start.lastIndexOf(x))) + 1) || later(start.lastIndexOf(' ')) || MOST;
}

/** Pages of a PDF without what repeats at the top and bottom of every one, and with sentences that were spread over lines put back together. */
export function tidy(pages) {
  const all = pages.map((p) => p.split('\n').map((l) => l.replace(/(?:[._·] ?){4,}/g, '… ').trim()).filter(Boolean)), seen = {};
  const atEdge = (lines) => lines.filter((_, i) => i < 2 || i > lines.length - 3), name = (line) => line.replace(/\d+/g, '').trim().toLowerCase();
  for (const lines of all) for (const n of new Set(atEdge(lines).map(name))) seen[n] = (seen[n] ?? 0) + 1;
  const repeats = (line) => seen[name(line)] >= 3 && seen[name(line)] > pages.length / 4;
  return all.map((lines) => { const edge = new Set(atEdge(lines)); return unwrap(lines.filter((l) => !(edge.has(l) && repeats(l)))); });
}

/** Lines in a PDF end where the paper does. */
function unwrap(lines) {
  const full = lines.map((l) => l.length).sort((a, b) => a - b)[Math.floor(lines.length * 0.8)] * 0.75;
  return lines.reduce((text, line, i) => {
    const before = lines[i - 1];
    if (!i) return line;
    if (/\p{L}-$/u.test(before) && /^\p{Ll}/u.test(line)) return text.slice(0, -1) + line; // one word on two lines
    // A new point, a new heading, or the next line of a table of contents.
    const starts = /^(?:[•◦▪‣–—*-]|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)]) |^\d+(?:\.\d+)* \p{Lu}/iu.test(line) || /…\s*\w{1,5}$/.test(before);
    return text + (!starts && (before.length > full || (before.length < 7 && line.length < 7)) ? ' ' : '\n') + line;
  }, '');
}
