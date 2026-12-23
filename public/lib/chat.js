// Reads the chats WhatsApp can export. This happens on the device: only what someone chooses to keep is sent anywhere.

// "23/12/26, 9:41 pm - Asha: Hello" on Android, "[23/12/26, 9:41:05 PM] Asha: Hello" on an iPhone.
const START = /^\[?(\d{1,4})[./-] ?(\d{1,2})[./-] ?(\d{1,4})[,.]? (?:\D{0,12} )?(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?(?: ?([ap])\.? ?m\.?)?(?:\] | - )/i;
const LINK = /https?:\/\/[^\s<>"]+/g;

/** Returns { people, messages: [{ text, added }] }, or null if the text is something else. */
export function readChat(text) {
  const found = [];
  for (const raw of text.replace(/\r/g, '').replace(/[\u202f\u00a0]/g, ' ').split('\n')) {
    const line = raw.replace(/^[\u200e\u200f\ufeff]+/, ''), start = START.exec(line);
    if (start) {
      const [, name, said] = /^([^:]{1,80}): ?(.*)$/.exec(line.slice(start[0].length)) ?? []; // without a name it is a notice, like someone joining
      found.push({ when: start, name, lines: [said] });
    } else if (found.length) found.at(-1).lines.push(raw);
    else if (line.trim()) return null;
  }
  const times = datesOf(found.map((m) => m.when)), messages = [];
  found.forEach(({ name, lines }, i) => {
    const said = name && clean(lines.join('\n'));
    if (said) messages.push({ text: said, added: times[i] });
  });
  const people = new Set(found.map((m) => m.name).filter(Boolean)).size;
  return people ? { people, messages } : null;
}

/** What someone wrote, without what WhatsApp puts in place of pictures, deleted messages and the like. */
function clean(text) {
  const said = text.replace(/^(?:.*\(file attached\)|\w{3}-\d{8}-WA\d+\.\w+ \([^()\n]*\))\n?/, '').replace(/\u200e?<attached: [^>\n]*>/g, '').replace(/\u200e(?:image|video|audio|GIF|sticker|document|Contact card) omitted/g, '').replace(/ ?\u200e?<This message was edited>/g, '').trim();
  // An iPhone marks its own words with an invisible sign. Android puts most of them in < >.
  return /^\u200e|^<[^<>\n]+>$|^(?:null|you deleted this message|this message was deleted|waiting for this message.*|missed (?:voice|video|group) .*call.*)\.?$/i.test(said) ? '' : said.replace(/[\u200e\u200f]/g, '');
}

/** The phone's language decides whether the day or the month comes first, and the file does not say. A chat only runs forwards, though. */
function datesOf(starts) {
  const read = (monthFirst) => {
    let last = 0, back = 0;
    const all = starts.map(([, a, b, c, hour, minute, half]) => {
      const [y, m, d] = a.length === 4 ? [a, b, c] : monthFirst ? [c, a, b] : [c, b, a];
      const time = new Date(y < 100 ? 2000 + Number(y) : Number(y), m - 1, d, half ? hour % 12 + (/p/i.test(half) ? 12 : 0) : hour, minute).getTime();
      if (m > 12 || d > 31 || time > Date.now() + 864e5) back += starts.length;
      if (time < last) back++;
      return (last = time);
    });
    return { all, back };
  };
  const usual = read(false), american = read(true);
  return (american.back < usual.back ? american : usual).all;
}

/** One entry for each link, with what was written on the same line. */
export function linksIn({ text, added }) {
  const links = text.match(LINK) ?? [];
  if (links.length < 2) return links.length ? [{ text, added }] : [];
  return text.split('\n').flatMap((line) => { const here = line.match(LINK) ?? []; return here.length === 1 ? [line.trim()] : here; }).map((t) => ({ text: t, added }));
}
