import { h, list } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { badge, hero, nothing, tile } from '../lib/tiles.js';
import { dayCurve, hourNow, skyAt } from '../lib/sky.js';
import { daysBetween } from '../shared/dates.js';
import { clock, fmt, isLate, plural, rupees } from '../shared/format.js';
import { summary } from '../shared/week.js';
import { keep, kept, S } from '../lib/store.js';
import { quickBox } from '../lib/quick.js';
import { deadlineItem, editDeadline, lineup, openDeadlines } from './deadlines.js';
import { confidenceTile, editDecision, reviewDecision, toDecide, toReview } from './decisions.js';
import { memoryItem } from './memory.js';
import { ask, budgetLeft, categoryBars, comparison, editTx, question, spent, toLabel, txItem } from './money.js';
import { openTodos, todoItem } from './todo.js';

// Shown once on each device after an update. The number changes with the list.
const NEWS = { id: '9', items: [
  ['mind', 'Picture', 'Save screenshots and photos', 'Paste, drop or share one, and find it later by its words.', 'memory'],
  ['mind', 'Idea', 'Ask your Memory', 'End a search with “?” for an answer from what you saved.', 'memory'],
  ['choice', 'target', 'Quick predictions', 'Type “80% sure I’ll pass the viva” in the box above.', 'decisions'],
  ['quiet', 'look', 'Light or dark', 'Choose on the Connect page.', 'connect'],
] };

const go = (page) => { location.hash = page; };

function headline(d) {
  if (!d) return 'No deadlines ahead';
  const n = daysBetween(S.today, d.due_day), at = d.due_time ? ` at ${clock(d.due_time)}` : '';
  return n < 2 ? `${d.title} is due ${n ? 'tomorrow' : 'today'}${at}` : n < 7 ? `${d.title} in ${n} days` : `${d.title} on ${fmt(d.due_day, { day: 'numeric', month: 'long' })}`;
}

export function overview() {
  const open = openDeadlines(), late = open.filter((d) => isLate(d, S.today)), next = open.find((d) => !isLate(d, S.today));
  const todos = openTodos(), pinned = todos.filter((t) => t.starred);
  const fresh = !S.deadlines.length && !S.todos.length && !S.transactions.length && !S.decisions.length;
  if (fresh) keep('news', NEWS.id); // to someone who has just arrived, everything is new
  const waiting = needsYou(), top = hero('sky',
    h('p', { class: 'over' }, fmt(S.today, { weekday: 'long', day: 'numeric', month: 'long' })), h('h1', { class: 'clamp' }, headline(next)),
    late.length > 0 && h('a', { class: 'pill late', href: '#deadlines' }, `${late.length} overdue`),
    dayCurve(open.filter((d) => d.due_day === S.today)), quickBox());
  for (const [name, colour] of Object.entries(skyAt(hourNow()))) top.style.setProperty(name, colour);
  return [top,
    fresh && gettingStarted(),
    waiting.length > 0 && h('section', {}, h('h2', { class: 'sr' }, 'Needs you'), h('ul', { class: 'asks' }, waiting)),
    kept('news') !== NEWS.id && news(),
    h('div', { class: 'cols wide-left' },
      h('div', { class: 'stack wide' },
        tile('plan', 'deadlines', 'Coming up', h('button', { class: 'plain', 'aria-label': 'Add a deadline', onclick: () => editDeadline() }, 'Add'),
          lineup(), list(open.slice(0, 5).map(deadlineItem), nothing('deadlines', 'Nothing due. Add a deadline to see it lined up here.')), open.length > 5 && h('a', { class: 'more', href: '#deadlines' }, `See all ${open.length} deadlines`)),
        S.week && yourWeek(),
        tile('money', 'money', 'Spent this month', h('a', { href: '#money' }, 'See all spending'),
          h('div', { class: 'split' }, h('div', { class: 'stack tight' }, h('p', { class: 'total num' }, rupees(spent())), budgetLeft() || comparison()),
            spent() > 0 ? categoryBars(4) : h('p', { class: 'muted' }, 'No spending recorded.')))),
      h('div', { class: 'stack wide' },
        tile('plan', 'todo', pinned.length ? 'Pinned to-dos' : 'To-do', h('a', { href: '#todo' }, todos.length ? `All ${plural(todos.length, 'to-do')}` : 'Add a to-do'),
          list((pinned.length ? pinned : todos).slice(0, 6).map(todoItem), nothing('check', 'Your list is clear.'))),
        tile('money', 'received', 'Latest payments', h('button', { class: 'plain', 'aria-label': 'Add a payment', onclick: () => editTx() }, 'Add'),
          list(S.transactions.slice(0, 4).map((t) => txItem(t)), nothing('money', 'Payments show up here once you add one or connect your phone.'))),
        confidenceTile(),
        S.resurface && tile('mind', 'memory', 'You saved this a while ago', null, h('ul', {}, memoryItem(S.resurface)))))];
}

const row = (area, name, title, about, label, onclick, more = {}) => h('li', { class: area }, badge(name), h('div', { class: 'grow' }, h('p', { class: 'title' }, title), about && h('p', { class: 'small muted clamp' }, about)), h('button', { onclick, ...more }, label));

function news() {
  const seen = () => { keep('news', NEWS.id); all.remove(); document.getElementById('main').focus({ preventScroll: true }); };
  const all = h('section', {}, h('div', { class: 'head' }, h('h2', {}, 'New in LIFE OS'), h('button', { class: 'plain', onclick: seen }, 'Got it')),
    h('ul', { class: 'asks' }, NEWS.items.map(([area, name, title, about, page]) => row(area, name, title, about, 'Try it', () => go(page), { 'aria-label': `Try it: ${title}` }))));
  return all;
}

/** Everything waiting for an answer, in one place. */
function needsYou() {
  const pays = toLabel(), finds = S.suggestions, checks = toReview(), choices = toDecide();
  return [
    pays.length > 0 && row('money', 'question', pays.length === 1 ? question(pays[0]) : `${pays.length} payments need a label`, pays.length === 1 && pays[0].payee && `Paid to ${pays[0].payee}`, pays.length === 1 && !pays[0].amount ? 'Add' : 'Label', () => ask()),
    finds.length > 0 && row('plan', 'mail', `${plural(finds.length, 'possible deadline')} found for you`, finds[0].title + (finds.length > 1 ? ` and ${finds.length - 1} more` : ''), 'Review', () => go('deadlines')),
    choices.length > 0 && row('choice', 'decisions', `Time to decide: ${choices[0].title}`, choices.length > 1 && `and ${choices.length - 1} more`, 'Decide', () => editDecision(choices[0], true)),
    checks.length > 0 && row('choice', 'target', checks[0].choice ? `How did it turn out? ${checks[0].title}` : 'How did it turn out?', `You predicted: ${checks[0].prediction}${checks.length > 1 ? `. ${checks.length - 1} more waiting` : ''}`, 'Record', () => reviewDecision(checks[0])),
  ].filter(Boolean);
}

/** A look back at the week that is ending or has just ended. */
function yourWeek() {
  const w = summary(S), top = Math.max(...w.days.map((d) => d.spent)), short = { day: 'numeric', month: 'short' }, gap = w.spent - w.before;
  const facts = [[w.done, 'plan', 'check', `${plural(w.done, 'thing')} done`], [w.missed, 'late', 'clock', `${plural(w.missed, 'deadline')} missed`], [w.checked, 'choice', 'target', `${w.right} of ${plural(w.checked, 'prediction')} came true`], [w.saved, 'mind', 'memory', `${plural(w.saved, 'thing')} saved`]].filter(([n]) => n);
  if (!w.spent && !facts.length) return null;
  const said = facts.length > 0 && h('ul', { class: 'facts' }, facts.map(([, area, name, text]) => h('li', { class: area }, icon(name), text)));
  return tile('quiet', 'week', 'Your week', h('span', { class: 'small muted num' }, `${S.week.monday.slice(5, 7) === w.sunday.slice(5, 7) ? Number(S.week.monday.slice(8)) : fmt(S.week.monday, short)} to ${fmt(w.sunday, short)}`), !w.spent ? said : h('div', { class: 'split' },
    h('div', { class: 'stack' }, h('div', { class: 'stack tight' }, h('p', { class: 'total num' }, rupees(w.spent)),
      h('p', { class: 'muted num' }, [w.before > 0 && gap !== 0 ? `${rupees(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'} than the week before` : 'Spent', w.most && `${rupees(w.most.spent)} on ${w.most.name}`].filter(Boolean).join(' · '))), said),
    h('ul', { class: 'year week money' }, w.days.map(({ day, spent: sum }) => h('li', { title: `${fmt(day, { weekday: 'long' })}: ${rupees(sum)}` },
      h('span', { class: 'bar' }, h('i', { style: { '--part': sum / top } })), h('span', { class: 'small', 'aria-hidden': 'true' }, fmt(day, { weekday: 'narrow' })), h('span', { class: 'sr' }, `${fmt(day, { weekday: 'long' })}: ${sum ? rupees(sum) : 'nothing spent'}`))))));
}

function gettingStarted() {
  const step = (area, name, title, text, hash) => h('li', {}, h('a', { class: `step ${area}`, href: '#' + hash }, badge(name), h('b', {}, title), h('span', { class: 'small muted' }, text)));
  return h('section', {}, h('h2', {}, 'Start here'), h('ul', { class: 'thirds' },
    step('plan', 'deadlines', 'Add your next deadline', 'Type it in plain words, like “OS quiz friday 10am”', 'deadlines'),
    step('mind', 'memory', 'Save something worth remembering', 'A link, a note or an idea you’ll want to find later', 'memory'),
    step('money', 'phone', 'Track your payments', 'Connect your Android phone, or add them by hand under Money', 'connect')));
}
