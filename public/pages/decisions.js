import { calibration } from '../shared/calibration.js';
import { AREAS, CONFIDENCE } from '../shared/categories.js';
import { addDays, parseQuickAdd } from '../shared/dates.js';
import { field, h, handIn, options, shortList, toast } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { badge, hero, tile } from '../lib/tiles.js';
import { closeDialog, openForm } from '../lib/dialog.js';
import { shortDay } from '../shared/format.js';
import { countWords, searchWords } from '../shared/text.js';
import { act, add, call, LATER, refresh, S } from '../lib/store.js';
import { placeName } from './reader.js';

// A decision moves through three stages: still deciding, waiting to see, and known. A prediction on its own has no choice, and starts at the second.
const undecided = (d) => !d.prediction;
const waiting = (d) => !!d.prediction && d.correct === null;
const alone = (d) => !!d.prediction && !d.choice;
export const toReview = () => S.decisions.filter((d) => waiting(d) && d.review_day <= S.today);
export const toDecide = () => S.decisions.filter((d) => undecided(d) && d.review_day <= addDays(S.today, 1));

const VERDICT = {
  matched: 'Your confidence matches your results.',
  over: 'You are more confident than your results support.',
  under: 'You are right more often than you expect.',
  'maybe-over': 'You’re leaning overconfident, but it could still be luck. More outcomes will tell.',
  'maybe-under': 'You’re leaning underconfident, but it could still be luck. More outcomes will tell.',
};

export function decisionsPage() {
  const all = S.decisions, soonest = (a, b) => a.review_day.localeCompare(b.review_day);
  const thinking = all.filter(undecided).sort(soonest), due = toReview().sort(soonest);
  const later = all.filter((d) => waiting(d) && d.review_day > S.today).sort(soonest);
  const known = all.filter((d) => d.correct !== null).sort((a, b) => b.reviewed_at.localeCompare(a.reviewed_at));
  const lessons = known.filter((d) => d.lesson), c = calibration(all);
  const count = (items) => items.length > 0 && h('span', { class: 'small muted num' }, String(items.length)), some = (items) => shortList(items.map(decisionItem), 5, (n) => `Show ${n} more`);
  const stage = (name, title, items, none) => tile('choice', name, title, count(items), items.length ? some(items) : h('p', { class: 'muted small' }, none));
  return [
    hero('choice', h('div', { class: 'head' }, h('h1', {}, 'Decisions'), h('button', { class: 'primary', onclick: () => editDecision() }, icon('plus'), 'New decision')),
      h('p', { class: 'over' }, c.n ? said(c) : 'Write down what you expect to happen and how sure you are. Later, record what happened. This shows whether your confidence matches how often you’re right.'), c.n > 0 && versus(c), predictBox()),
    due.length > 0 && tile('choice', 'target', 'Ready to check', count(due), some(due)),
    h('div', { class: 'cols stages' },
      h('div', { class: 'stack wide' }, stage('question', 'Still deciding', thinking, 'Nothing to decide right now.'), stage('clock', 'Waiting to see', later, 'Decisions you have made wait here until their check date.'), c.n > 0 && confidence(c)),
      h('div', { class: 'stack wide' }, stage('check', 'Outcomes', known, 'What really happened, once you record it.'),
        lessons.length > 0 && tile('choice', 'lesson', 'What you’ve learned', null, h('ul', { class: 'lessons' }, lessons.slice(0, 6).map((d) => h('li', { class: 'card' }, h('p', { class: 'title' }, d.lesson), h('p', { class: 'small muted' }, `From: ${d.title}`)))))))];
}

/** One line, how sure, and when to check: the quickest way to find out how good your predictions are. */
function predictBox() {
  let picked = false;
  const by = h('input', { type: 'date', value: addDays(S.today, 7), min: S.today, required: true, 'aria-label': 'Check on', title: 'Check on', 'data-key': 'predict-by', onchange: () => { picked = true; } });
  const sure = h('select', { 'aria-label': 'How sure are you?', 'data-key': 'predict-sure' }, CONFIDENCE.map((c) => h('option', { value: c }, `${c}% sure`)));
  sure.value = '70';
  const text = h('input', { placeholder: 'I’ll score above 80 in the DBMS quiz', 'aria-label': 'What do you predict?', required: true, maxlength: 200, 'data-key': 'predict',
    oninput: () => { const { day } = parseQuickAdd(text.value, S.today); if (!picked) by.value = day ?? addDays(S.today, 7); } });
  return h('form', { class: 'quick predict', onfocusin: (e) => e.currentTarget.classList.add('used'), oninput: (e) => e.currentTarget.classList.add('used'), onsubmit: async (e) => {
    e.preventDefault();
    const item = { prediction: text.value, confidence: Number(sure.value), review_day: by.value };
    sure.value = '70'; picked = false;
    if (await handIn(text, async () => toast(await add('decisions', item) ? LATER : `We’ll ask on ${shortDay(item.review_day)}`))) return refresh();
    sure.value = item.confidence; by.value = item.review_day;
  } }, text, sure, by, h('button', { class: 'primary' }, 'Predict'));
}

const said = (c) => VERDICT[c.verdict] ?? `${c.n} of 10 outcomes recorded. After 10, LIFE OS will say whether you tend to be over- or underconfident.`;

/** How sure you were against how often you were right: two numbers, and a bar with a line at how sure you were. */
const versus = (c) => h('div', { class: 'stack tight' },
  h('div', { class: 'versus num' }, h('div', {}, h('b', {}, `${c.expected}%`), h('span', { class: 'muted' }, 'sure, on average')), h('div', {}, h('b', {}, `${c.actual}%`), h('span', { class: 'muted' }, `right, ${c.right} of ${c.n}`))),
  h('div', { class: 'bars calibration' }, h('svg', { 'aria-hidden': 'true' }, h('rect', { class: 'track', width: '100%', height: 10, y: 4, rx: 5 }), h('rect', { class: 'fill', width: `${c.actual}%`, height: 10, y: 4, rx: 5 }),
    h('line', { class: 'target', x1: `${Math.min(c.expected, 99.5)}%`, x2: `${Math.min(c.expected, 99.5)}%`, y1: 2, y2: 16 }))));

/** The same in short, for the first page. */
export function confidenceTile() {
  const c = calibration(S.decisions);
  return tile('choice', 'decisions', 'Your confidence', h('a', { href: '#decisions' }, 'See decisions'),
    c.n ? [versus(c), h('p', { class: 'muted' }, said(c))] : [h('p', { class: 'muted' }, 'Making a choice? Write down what you expect and how sure you are, and find out how good your predictions are.'), h('div', {}, h('button', { onclick: () => editDecision() }, icon('plus'), 'New decision'))]);
}

function confidence(c) {
  return tile('choice', 'decisions', 'How good is your confidence?', null,
    h('ul', { class: 'bars calibration' }, c.levels.map((l) => h('li', {},
      h('div', { class: 'label' }, h('span', {}, `When ${l.level}% sure`), h('span', { class: 'num' }, `right ${l.right} of ${l.n}`)),
      h('svg', { 'aria-hidden': 'true' }, h('rect', { class: 'track', width: '100%', height: 10, y: 4, rx: 5 }), h('rect', { class: 'fill', width: `${l.right / l.n * 100}%`, height: 10, y: 4, rx: 5 }),
        h('line', { class: 'target', x1: `${l.level}%`, x2: `${l.level}%`, y1: 2, y2: 16 }))))),
    h('p', { class: 'small muted' }, 'The bar is how often you were right. The line marks how sure you were.'),
    c.areas.length > 1 && h('details', {}, h('summary', {}, 'By area'), h('ul', { class: 'bars' }, c.areas.map((a) => h('li', { class: 'label' }, h('span', {}, a.area), h('span', { class: 'num' }, `right ${a.right} of ${a.n}`))))));
}

export function decisionItem(d) {
  const about = undecided(d) ? [d.review_day < S.today ? 'Overdue' : `By ${shortDay(d.review_day)}`, d.options.split('\n').filter(Boolean).join(' / ')].filter(Boolean).join(' · ') : [!alone(d) && `Chose ${d.choice} · `, h('span', { class: 'sr' }, `${d.confidence}% sure: `), alone(d) ? ['Prediction', d.area].filter(Boolean).join(' · ') : d.prediction];
  const status = undecided(d) ? '' : waiting(d) ? shortDay(d.review_day) : [icon(d.correct ? 'check' : 'close'), d.correct ? 'Came true' : 'Did not'];
  const ready = waiting(d) && d.review_day <= S.today;
  return h('li', { class: 'choice' }, h('button', { class: 'row', 'data-key': 'n' + d.id, onclick: () => (d.correct !== null ? reviewDecision(d) : alone(d) ? editPrediction(d) : editDecision(d)) },
    undecided(d) ? badge('question') : h('span', { class: 'badge num', 'aria-hidden': 'true' }, `${d.confidence}%`),
    h('span', { class: 'grow' }, h('span', { class: 'title' }, d.title), h('span', { class: 'small muted clamp' }, about), status && !ready && h('span', { class: `small status ${d.correct ? 'good' : ''}` }, status))),
  ready && h('button', { onclick: () => reviewDecision(d), 'aria-label': `Record what happened with ${d.title}` }, 'Record'),
  undecided(d) && h('button', { onclick: () => editDecision(d, true), 'aria-label': `Decide: ${d.title}` }, 'Decide'));
}

/** What earlier decisions have to say about a new one: how you did in this area, and what you learned. */
function lookBack(title, area) {
  const known = S.decisions.filter((d) => d.correct !== null);
  const words = searchWords(title);
  const near = (d) => countWords(`${d.title} ${d.choice}`, words) * 2 + (area && d.area === area ? 1 : 0);
  const lessons = known.filter((d) => d.lesson && near(d) > 0).sort((a, b) => near(b) - near(a) || b.reviewed_at.localeCompare(a.reviewed_at)).slice(0, 3);
  const same = known.filter((d) => area && d.area === area), right = same.filter((d) => d.correct).length;
  if (!lessons.length && same.length < 3) return [];
  return [h('p', { class: 'small' }, h('b', {}, 'From your past decisions')),
    same.length >= 3 && h('p', { class: 'small' }, `${area}: your predictions came true ${right} of ${same.length} times.`),
    lessons.length > 0 && h('ul', { class: 'small bullets' }, lessons.map((d) => h('li', {}, d.lesson, h('span', { class: 'muted' }, ` (${d.title})`))))].filter(Boolean);
}

/** Saved notes and links about the same thing, to read without leaving the form. */
async function fromMemory(title) {
  if (!searchWords(title).length) return [];
  const { results, weak } = await call('GET', 'memories?' + new URLSearchParams({ q: title })).catch(() => ({ results: [] }));
  if (weak || !results.length) return [];
  return [h('p', { class: 'small' }, h('b', {}, 'From your Memory')), results.slice(0, 3).map((m) => h('details', { class: 'small' }, h('summary', {}, m.title),
    (m.passage || m.description || m.body) && h('p', { class: 'body clamp more' }, m.passage ? `${placeName(m.unit, m.places[0])}: ${m.passage}` : m.description || m.body), m.url && h('a', { href: m.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open the page')))].flat();
}

/** How a stated confidence has worked out before. */
function trackRecord(level) {
  const c = calibration(S.decisions), at = c.levels.find((l) => l.level === level);
  if (at?.n >= 3) return `When you said ${level}% before, you were right ${at.right} of ${at.n} times.`;
  return c.verdict === 'over' ? 'You’ve tended to be too sure. Would you bet on this one?' : '';
}

const long = (value, props = {}) => h('textarea', { value: value ?? '', rows: 2, maxlength: 1000, ...props });

/** The same form for thinking it over and for deciding. Choosing something brings up the prediction. */
export function editDecision(d = {}, deciding = !!d.choice) {
  const title = h('input', { value: d.title ?? '', required: true, maxlength: 200, placeholder: 'Which internship to take' });
  const choices = long(d.options, { placeholder: 'One per line' });
  const area = h('select', {}, h('option', { value: '' }, 'None'), options(AREAS));
  area.value = d.area ?? '';
  const choice = h('input', { value: d.choice ?? '', maxlength: 300 });
  const reason = long(d.reason);
  const prediction = long(d.prediction, { placeholder: 'I will get a return offer by August' });
  const sure = h('select', {}, CONFIDENCE.map((c) => h('option', { value: c }, c === 50 ? '50%, a coin flip' : c === 99 ? '99%, almost certain' : `${c}%`)));
  sure.value = String(d.choice ? d.confidence : 70);
  const review = h('input', { type: 'date', value: d.choice ? d.review_day : addDays(S.today, 30) });
  const by = h('input', { type: 'date', value: !d.choice && d.review_day ? d.review_day : addDays(S.today, 7) });

  const past = h('div', { class: 'past stack tight', 'aria-live': 'polite' }), saved = h('div', { class: 'past stack tight', 'aria-live': 'polite', hidden: true }), record = h('p', { class: 'small muted', 'aria-live': 'polite' });
  const compare = () => { const found = lookBack(title.value, area.value); past.replaceChildren(...found); past.hidden = !found.length; };
  const judge = () => { record.textContent = trackRecord(Number(sure.value)); record.hidden = !record.textContent; };
  let asked = '';
  const recall = async () => {
    const about = asked = title.value.trim(), found = await fromMemory(about);
    if (about === asked) { saved.replaceChildren(...found); saved.hidden = !found.length; } // unless the title changed again
  };
  title.addEventListener('change', () => { compare(); recall(); }); area.addEventListener('change', compare); sure.addEventListener('change', judge);
  compare(); judge();
  if (d.title && !d.choice) recall();

  const stage = (value, label) => h('label', { class: 'pick' }, h('input', { type: 'radio', name: 'stage', value, checked: deciding === (value === 'made'), onchange: () => { deciding = value === 'made'; draw(); } }), label);
  const pickOption = h('div', { class: 'chips' });
  const made = h('div', { class: 'stack' }, field('What did you choose?', choice), pickOption, field('Why? (optional)', reason), field('What do you predict will happen?', prediction),
    h('div', { class: 'pair' }, field('How sure are you?', sure), field('Check back on', review)), record);
  const thinking = field('Decide by', by);
  const draw = () => {
    made.hidden = !deciding; thinking.hidden = deciding;
    for (const el of [choice, prediction, review]) el.required = deciding;
    by.required = !deciding;
    const lines = choices.value.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 6);
    pickOption.replaceChildren(...lines.map((l) => h('button', { type: 'button', class: 'chip', onclick: () => { choice.value = l.slice(0, 300); } }, l)));
  };
  choices.addEventListener('input', draw);
  draw();

  const data = () => ({ title: title.value, options: choices.value, area: area.value, confidence: Number(sure.value),
    ...(deciding ? { choice: choice.value, reason: reason.value, prediction: prediction.value, review_day: review.value } : { choice: '', reason: reason.value, prediction: '', review_day: by.value }) });
  openForm([d.id ? (deciding && !d.choice ? 'Make the decision' : 'Edit decision') : 'New decision', 'choice'], [
    field('What are you deciding?', title), field('Area (optional)', area), past, saved, field('Options (optional)', choices),
    !d.choice && h('fieldset', {}, h('legend', {}, 'Where are you with it?'), stage('thinking', 'Still deciding'), stage('made', 'I’ve decided')),
    made, thinking,
    d.id && d.choice && h('button', { type: 'button', onclick: () => reviewDecision(d) }, 'Record what happened')],
  { save: () => (d.id ? call('PATCH', 'decisions/' + d.id, data()) : add('decisions', data()).then((waits) => waits && LATER)), remove: d.id && (() => call('DELETE', 'decisions/' + d.id)) });
}

function editPrediction(d) {
  const prediction = long(d.prediction, { required: true, maxlength: 200 }), review = h('input', { type: 'date', value: d.review_day, required: true });
  const sure = h('select', {}, CONFIDENCE.map((c) => h('option', { value: c }, `${c}%`))), area = h('select', {}, h('option', { value: '' }, 'None'), options(AREAS));
  sure.value = String(d.confidence); area.value = d.area;
  openForm(['Edit prediction', 'choice'], [field('What do you predict?', prediction), h('div', { class: 'pair' }, field('How sure are you?', sure), field('Check on', review)), field('Area (optional)', area),
    h('button', { type: 'button', onclick: () => reviewDecision(d) }, 'Record what happened')],
  { save: () => call('PATCH', 'decisions/' + d.id, { prediction: prediction.value, confidence: Number(sure.value), review_day: review.value, area: area.value }), remove: () => call('DELETE', 'decisions/' + d.id) });
}

export function reviewDecision(d) {
  const outcome = long(d.outcome, { maxlength: 2000 }), lesson = long(d.lesson, { maxlength: 2000 });
  const later = () => {
    const day = addDays(S.today, 14);
    closeDialog();
    act('PATCH', 'decisions/' + d.id, { postpone: day }, `We’ll ask again on ${shortDay(day)}`);
  };
  const pick = (value, label) => h('label', { class: 'pick' }, h('input', { type: 'radio', name: 'correct', value, required: true, checked: d.correct !== null && String(d.correct) === value }), label);
  const came = h('fieldset', {}, h('legend', {}, 'Did your prediction come true?'), pick('1', 'Yes'), pick('0', 'No'));
  openForm([alone(d) ? 'How did it turn out?' : d.title, 'choice'], [
    h('p', {}, h('b', {}, `You were ${d.confidence}% sure: `), d.prediction), !alone(d) && h('p', { class: 'small muted' }, `You chose ${d.choice}${d.reason ? ' because: ' + d.reason : ''}`),
    came, field('What actually happened? (optional)', outcome), field('What will you do differently? (optional)', lesson),
    d.correct === null && h('button', { type: 'button', onclick: later }, 'Too early to tell, ask me in 2 weeks')],
  { save: () => call('PATCH', 'decisions/' + d.id, { correct: came.querySelector(':checked').value === '1', outcome: outcome.value, lesson: lesson.value }), remove: () => call('DELETE', 'decisions/' + d.id) });
}
