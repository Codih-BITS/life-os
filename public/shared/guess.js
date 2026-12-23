// Works out what a line of plain text is meant to be, so one box can take anything.
import { CONFIDENCE } from './categories.js';
import { addDays, parseQuickAdd } from './dates.js';

const MONEY = /(?:₹|\brs\.?|\binr)\s*(\d[\d,]*(?:\.\d{1,2})?)|^(?:(?:paid|spent|gave)\s+)?(\d[\d,]*(?:\.\d{1,2})?)(?=\s+(?:for|on|to|at)?\s*\p{L})/iu;
const TASK = /^(?:add|apply|ask|book|bring|buy|call|cancel|charge|check|clean|collect|complete|do|email|fill|find|finish|fix|get|give|go|install|mail|make|meet|message|order|pack|pay|pick|plan|post|prepare|print|register|remind|renew|reply|return|revise|send|sign|start|study|submit|take|talk|tell|text|update|upload|visit|wash|write)\b/i;
// How sure someone is: "80% sure", "80% it rains" or "it rains, 80%". Not "50% off" or "I'll score above 80%".
const SURE = /(?:\bi(?:['’]?m| am)\s+)?(?<![\d.])(100|\d{2})\s?%\s*(?:sure|certain|confident|chance|likely)\b(?:\s+(?:that|of)\b)?[\s,:;.-]*|^(\d{2})\s?%[\s,:-]+(?=(?:i|it|he|she|they|we|you|the|that|there|my|our)\b)|\s*[,(]\s*(\d{2})\s?%\)?$/i;
const QUESTION = /^(?:how|that|the|what|when|where|which|who|why)\b|\?$/i;

/** Returns the possible actions, likeliest first: [{ type: 'prediction' | 'deadline' | 'payment' | 'todo' | 'memory' | 'search', ... }] */
export function guess(text, today) {
  const line = text.trim();
  if (!line) return [];
  const { title, day, time, repeats } = parseQuickAdd(line, today);
  const m = MONEY.exec(line), paise = m ? Math.round(Number((m[1] ?? m[2]).replace(/,/g, '')) * 100) : 0;
  const link = /\bhttps?:\/\/\S/i.test(line), sure = SURE.exec(line), percent = Number(sure?.slice(1).find(Boolean)), expected = sure && tidyEnd(line.replace(sure[0], ' '));
  const all = {
    prediction: !link && percent >= 50 && /\s/.test(expected) && { type: 'prediction', prediction: expected, confidence: nearest(percent), review_day: day ?? addDays(today, 7) },
    deadline: day && title && !link && { type: 'deadline', title, due_day: day, due_time: time, repeats },
    // "120 lunch" is money, "2 eggs for breakfast tomorrow" is not.
    payment: paise > 0 && !link && (m[1] || !day) && { type: 'payment', amount: paise, note: tidy(line.replace(m[0], ' ')) },
    todo: !link && { type: 'todo', title: line },
    memory: { type: 'memory', text: line },
    search: !link && { type: 'search', q: line },
  };
  const first = link ? 'memory' : all.prediction ? 'prediction' : QUESTION.test(line) ? 'search' : all.payment && (m[1] || !TASK.test(line)) ? 'payment' : all.deadline ? 'deadline'
    : line.split(/\s+/).length > 12 ? 'memory' : TASK.test(line) ? 'todo' : 'search';
  return [all[first], ...Object.entries(all).filter(([type, x]) => x && type !== first).map(([, x]) => x)];
}

const nearest = (n) => CONFIDENCE.reduce((best, c) => (Math.abs(c - n) < Math.abs(best - n) ? c : best));
const tidyEnd = (s) => s.replace(/\s+/g, ' ').trim().replace(/[\s,;:-]+$/, '');
const tidy = (s) => s.replace(/\s+/g, ' ').trim().replace(/^(?:(?:paid|spent|gave|for|on|to|at)\s+)+/i, '').replace(/\s+(?:for|on|to|at)$/i, '').trim();
