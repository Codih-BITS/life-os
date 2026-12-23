import { addDays, parseQuickAdd } from '../shared/dates.js';
import { field, h, handIn, toast } from '../lib/dom.js';
import { badge, hero, nothing, tile } from '../lib/tiles.js';
import { closeDialog, openDialog, openForm } from '../lib/dialog.js';
import { clock, dueText, fmt, isLate, plural, shortDay } from '../shared/format.js';
import { act, add, call, LATER, refresh, S, tick } from '../lib/store.js';

export const openDeadlines = () => S.deadlines.filter((d) => !d.done_at);

export function deadlineItem(d) {
  const due = dueText(d, S.today);
  return h('li', { class: d.done_at && 'done' },
    h('input', { type: 'checkbox', checked: !!d.done_at, 'aria-label': `Done: ${d.title}`, 'data-key': 'dc' + d.id, onchange: (e) => tick('deadlines/' + d.id, e.target.checked) }),
    h('button', { class: 'row', 'data-key': 'd' + d.id, onclick: () => editDeadline(d) },
      h('span', { class: 'grow' }, h('span', { class: 'title' }, d.title), about(d) && h('span', { class: 'small muted clamp' }, about(d))),
      !d.done_at && h('span', { class: 'right small' }, h('span', { class: `due ${due.tone}` }, due.text), d.due_time && h('span', { class: 'muted' }, clock(d.due_time)))));
}

const about = (d) => [d.repeats && `Every ${d.repeats}`, d.notes].filter(Boolean).join(' · ');

/** What a day does and says, however it is drawn. */
const dayProps = (day, due, more = '') => ({ class: `${due.length ? 'has' : ''} ${more}`, title: due.map((d) => d.title).join('\n') || 'Add a deadline', onclick: () => (due.length ? showDay(day, due) : editDeadline({ due_day: day })) });
const dayWords = (day, due) => h('span', { class: 'sr' }, ` ${fmt(day, { month: 'long' })}. ${due.length ? `${due.length} due: ${due.map((d) => d.title).join(', ')}` : 'Nothing due. Add a deadline'}`);
const dots = (due) => h('span', { class: 'dots', 'aria-hidden': 'true' }, due.slice(0, 3).map(() => h('i')));

/** Two weeks of days, with a dot for each deadline. */
export function lineup() {
  const open = openDeadlines();
  return h('div', { class: 'lineup' }, Array.from({ length: 14 }, (_, i) => {
    const day = addDays(S.today, i), due = open.filter((d) => d.due_day === day);
    return h('button', dayProps(day, due), h('span', { class: 'small muted' }, i ? fmt(day, { weekday: 'short' }) : 'Today'), h('b', {}, String(Number(day.slice(8)))), dayWords(day, due), dots(due));
  }));
}

/** Five whole weeks, starting with this one, with the names of what is due. On a phone, dots stand in for the names. */
function calendar() {
  const open = openDeadlines(), monday = addDays(S.today, -((new Date(S.today + 'T00:00:00Z').getUTCDay() + 6) % 7)), days = Array.from({ length: 35 }, (_, i) => addDays(monday, i));
  const number = (day, i) => h('b', {}, String(Number(day.slice(8))), (i === 0 || day.endsWith('-01')) && h('span', { class: 'wide-only' }, ' ' + fmt(day, { month: 'short' })));
  return h('div', { class: 'weeks' }, days.slice(0, 7).map((day) => h('span', { class: 'name small muted', 'aria-hidden': 'true' }, fmt(day, { weekday: 'short' }))), days.map((day, i) => {
    if (day < S.today) return h('span', { class: 'gone', 'aria-hidden': 'true' }, number(day, i));
    const due = open.filter((d) => d.due_day === day), most = due.length > 2 ? 1 : 2;
    return h('button', dayProps(day, due, day === S.today && 'today'), number(day, i), dayWords(day, due),
      h('span', { class: 'wide-only names', 'aria-hidden': 'true' }, due.slice(0, most).map((d) => h('span', { class: day <= addDays(S.today, 1) ? 'mark urgent' : 'mark' }, d.title)), due.length > most && h('span', { class: 'small muted' }, `and ${due.length - most} more`)),
      h('span', { class: 'narrow-only' }, dots(due)));
  }));
}

/** On a phone, deadlines and to-dos share a place in the bar at the bottom. This goes between the two. */
export const planSwitch = (page) => h('div', { class: 'switch' }, [['deadlines', 'Deadlines'], ['todo', 'To-do']].map(([id, name]) => h('a', { href: '#' + id, 'aria-current': id === page && 'page' }, name)));

function showDay(day, due) {
  openDialog([shortDay(day), 'plan'], h('ul', { class: 'list' }, due.map((d) => h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => editDeadline(d) },
    h('span', { class: 'grow' }, d.title), d.due_time && h('span', { class: 'muted small' }, clock(d.due_time)))))),
  h('div', { class: 'actions' }, h('button', { type: 'button', onclick: () => editDeadline({ due_day: day }) }, 'Add another'), h('button', { type: 'button', class: 'plain', onclick: closeDialog }, 'Close')));
}

export function deadlinesPage() {
  const open = openDeadlines();
  const weekEnd = addDays(S.today, 7), monthEnd = addDays(S.today, 30);
  const groups = [
    ['Overdue', open.filter((d) => isLate(d, S.today))],
    ['Next 7 days', open.filter((d) => !isLate(d, S.today) && d.due_day < weekEnd)],
    ['Next 30 days', open.filter((d) => d.due_day >= weekEnd && d.due_day < monthEnd)],
    ['Later', open.filter((d) => d.due_day >= monthEnd)],
  ].filter(([, items]) => items.length);
  const near = groups.filter(([name]) => name === 'Overdue' || name === 'Next 7 days'), far = groups.filter((group) => !near.includes(group));
  const done = S.deadlines.filter((d) => d.done_at).sort((a, b) => b.done_at.localeCompare(a.done_at));
  const tip = 'Type it with the date and LIFE OS will pick it out.';
  const hint = h('p', { class: 'small muted', 'aria-live': 'polite' }, tip);
  const input = h('input', { placeholder: 'DBMS assignment 28 dec 5pm', 'aria-label': 'New deadline', required: true, maxlength: 200, 'data-key': 'deadline-input',
    oninput: () => {
      const q = parseQuickAdd(input.value, S.today);
      hint.textContent = q.day ? `${q.title || 'Untitled'}, due ${shortDay(q.day)}${q.time ? ' at ' + clock(q.time) : ''}${q.repeats ? `, then every ${q.repeats}` : ''}` : tip;
    } });
  const late = groups[0]?.[0] === 'Overdue' ? groups[0][1].length : 0;
  return [
    hero('plan', planSwitch('deadlines'), h('div', { class: 'stack tight' }, h('h1', {}, 'Deadlines'), h('p', { class: 'over' }, open.length ? `${open.length - late} ahead${late ? `, ${late} overdue` : ''}` : 'Nothing due')),
      h('div', { class: 'stack tight' }, h('form', { class: 'quick', onsubmit: async (e) => {
      e.preventDefault();
      const q = parseQuickAdd(input.value, S.today);
      input.blur();
      const found = { title: q.title, due_day: q.day, due_time: q.time, repeats: q.repeats };
      if (!q.title || !q.day) { input.removeAttribute('data-key'); return editDeadline(found); } // once it is saved there, it need not stay here
      if (await handIn(input, async () => toast(await add('deadlines', found) ? LATER : 'Deadline added'))) await refresh();
      } }, input, h('button', { class: 'primary' }, 'Add')), hint)),
    S.suggestions.length > 0 && tile('plan', 'mail', 'Found for you', null, h('ul', { class: 'list' }, S.suggestions.map(suggestionItem))),
    tile('plan', 'deadlines', 'The next five weeks', null, calendar()),
    groups.length ? h('div', { class: near.length && far.length ? 'cols' : '' }, [near, far].filter((part) => part.length).map((part) => h('div', { class: 'stack wide' },
      part.map(([name, items]) => tile('plan', null, name, h('span', { class: 'small muted' }, plural(items.length, 'deadline')), h('ul', { class: 'list' }, items.map(deadlineItem))))))) : nothing('deadlines', 'Nothing due. Add your next deadline above.'),
    done.length > 0 && h('details', { class: 'tile' }, h('summary', {}, `Done in the last 30 days (${done.length})`), h('ul', { class: 'list' }, done.map(deadlineItem)))];
}

/** "Placement Unit <placement@college.example>" is only called by its name. */
const whoFrom = (s) => s.sender.replace(/\s*<[^>]*>$/, '').replace(/^"|"$/g, '') || s.sender;

function suggestionItem(s) {
  const review = () => editDeadline({ ...s, suggestion: s.id });
  return h('li', { class: 'wrap' },
    h('div', { class: 'grow' }, h('p', { class: 'title' }, s.title), h('p', { class: 'small muted' }, `${shortDay(s.due_day)}${s.due_time ? ', ' + clock(s.due_time) : ''} · “${s.excerpt}” from ${whoFrom(s)}`)),
    h('div', { class: 'actions' }, h('button', { onclick: review, 'aria-label': `Review ${s.title}` }, 'Review'),
      h('button', { class: 'plain', 'aria-label': `Dismiss ${s.title}`, onclick: () => act('POST', 'suggestions/' + s.id, { accept: false }) }, 'Dismiss')));
}

export function editDeadline(d = {}) {
  const title = h('input', { value: d.title ?? '', required: true, maxlength: 200 });
  const day = h('input', { type: 'date', value: d.due_day ?? '', required: true });
  const time = h('input', { type: 'time', value: d.due_time ?? '' });
  const notes = h('textarea', { value: d.notes ?? '', rows: 2, maxlength: 2000 });
  const repeats = h('select', {}, h('option', { value: '' }, 'Never'), h('option', { value: 'week' }, 'Every week'), h('option', { value: 'month' }, 'Every month'));
  repeats.value = d.repeats ?? '';
  const data = () => ({ title: title.value, due_day: day.value, due_time: time.value, notes: notes.value, repeats: repeats.value });
  openForm([d.suggestion ? 'Add this deadline?' : d.id ? 'Edit deadline' : 'New deadline', 'plan'], [
    d.excerpt && h('p', { class: 'small muted' }, `“${d.excerpt}” from ${whoFrom(d)}`),
    field('Name', title), h('div', { class: 'pair' }, field('Date', day), field('Time (optional)', time)), !d.feed_id && field('Repeats', repeats), field('Notes (optional)', notes),
    d.feed_id && h('p', { class: 'small muted' }, 'From your connected calendar, which also decides the name and date.'),
    d.link && h('a', { href: d.link, target: '_blank', rel: 'noopener' }, d.feed_id ? 'Open its page' : 'Open the email')],
  {
    saveLabel: d.suggestion || !d.id ? 'Add deadline' : 'Save',
    save: () => (d.suggestion ? call('POST', 'suggestions/' + d.suggestion, { ...data(), accept: true })
      : d.id ? call('PATCH', 'deadlines/' + d.id, data()) : add('deadlines', data()).then((waits) => waits && LATER)),
    remove: d.id && !d.suggestion && (() => call('DELETE', 'deadlines/' + d.id)),
  });
}
