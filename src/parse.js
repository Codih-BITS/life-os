import { findDate } from '../public/shared/dates.js';

/**
 * Reads a payment message. Returns { amount (paise), direction, payee, ref }
 * or null when it is not clearly a completed payment.
 */
export function parsePayment(raw) {
  const text = raw.replace(/[ \t\u00a0]+/g, ' ').trim();
  const money = /(?:₹|\brs\.?|\binr)\s*(\d[\d,]*(?:\.\d{1,2})?)/i.exec(text);
  if (!money) return null;
  const amount = Math.round(Number(money[1].replace(/,/g, '')) * 100);
  if (!amount) return null;

  if (/\b(failed|failure|declined|unsuccessful|cancell?ed|pending|processing|request(?:ed|ing|s)?|otp|up ?to|win|won|offer|due)\b/i.test(text)) return null;

  let direction;
  if (/\b(?:paid|sent) (?:to )?you\b|\byou(?: have|’ve|'ve)?(?: successfully)? received\b/i.test(text) || /\brefund/i.test(text)) direction = 'in';
  else if (/\b(?:paid|sent|debited|spent|transferred|received by|payment (?:of|to)|payment successful|purchase)\b/i.test(text)) direction = 'out';
  else if (/\b(?:received|credited|added)\b/i.test(text)) direction = 'in';
  else return null;

  const ref = /\b(?:utr|(?:upi )?ref(?:erence)?|txn|transaction)(?: ?(?:no|id|number))?[.:#\s]*((?=[a-z]*\d)[a-z0-9]{8,})\b/i.exec(text)?.[1] ?? null;
  return { amount, direction, payee: findPayee(text, direction), ref };
}

/** FamPay may only say "₹41 left this week". Returns that balance in paise, or null. */
export function parseBalance(raw) {
  const m = /₹\s*(\d[\d,]*(?:\.\d{1,2})?) left this week\b/i.exec(raw);
  return m ? Math.round(Number(m[1].replace(/,/g, '')) * 100) : null;
}

const END = String.raw`(?=\s+(?:on|via|using|from|to|was|is|for|has|successful(?:ly)?|with|ref|utr|upi|₹|rs)\b|\s+at \d|\s*₹|[,!|\n(;]|\.(?:\s|$)|$)`;

function findPayee(text, direction) {
  const patterns = direction === 'out'
    ? [`\\b(?:to|at|received by)\\s+(.+?)${END}`]
    : [`(?:^|\\n)(.+?)(?: has)? (?:paid|sent) (?:to )?you\\b`, `\\bfrom\\s+(.+?)${END}`];
  for (const p of patterns) {
    for (const m of text.matchAll(new RegExp(p, 'gi'))) {
      const name = m[1].replace(/^(?:vpa|merchant)\s+/i, '').trim();
      if (name && !/^(?:you|your|a\/c|ac\b|account|bank|₹|rs\b)/i.test(name)) return name.slice(0, 80);
    }
  }
  return '';
}

const CUE = /\b(deadline|due|last date|last day|submi(?:t|ssion)|register|registration|apply|closes?|closing|on or before|no later than|latest by|expires?)\b/i;

/** Finds a deadline in an email. Returns { day, time, excerpt } or null. */
export function parseDeadlineEmail({ subject, text, day }) {
  const lines = [subject, ...text.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/)].map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    if (!CUE.test(lines[i])) continue;
    // "Deadline:" often sits on the line above its date.
    for (const chunk of [lines[i], `${lines[i]} ${lines[i + 1] ?? ''}`]) {
      const found = findDate(chunk, day);
      if (found && found.day >= day) return { day: found.day, time: found.time, excerpt: chunk.slice(0, 240) };
    }
  }
  return null;
}
