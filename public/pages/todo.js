import { parseQuickAdd } from '../shared/dates.js';
import { shortDay } from '../shared/format.js';
import { field, h, handIn, toast } from '../lib/dom.js';
import { hero, iconButton, nothing, tile } from '../lib/tiles.js';
import { openForm } from '../lib/dialog.js';
import { act, add, call, LATER, refresh, S, tick } from '../lib/store.js';
import { planSwitch } from './deadlines.js';

export const openTodos = () => S.todos.filter((t) => !t.done_at);

export function todoItem(t) {
  return h('li', { class: t.done_at && 'done' },
    h('input', { type: 'checkbox', checked: !!t.done_at, 'aria-label': `Done: ${t.title}`, 'data-key': 'tc' + t.id, onchange: (e) => tick('todos/' + t.id, e.target.checked) }),
    h('button', { class: 'row', 'data-key': 't' + t.id, onclick: () => editTodo(t) }, h('span', { class: 'grow title' }, t.title)),
    !t.done_at && iconButton('star', `Pin ${t.title} to Today`, { class: 'tool star', 'data-key': 'ts' + t.id, 'aria-pressed': t.starred ? 'true' : 'false', onclick: () => act('PATCH', 'todos/' + t.id, { starred: !t.starred }) }));
}

export function todoPage() {
  const open = openTodos(), done = S.todos.filter((t) => t.done_at), pinned = open.filter((t) => t.starred), others = open.filter((t) => !t.starred);
  const save = async (kind, item, message) => {
    if (!await handIn(input, async () => { const waits = await add(kind, item); if (waits || message) toast(waits ? LATER : message); })) return;
    await refresh();
    document.getElementById('todo-input')?.focus();
  };
  const dated = h('div', { 'aria-live': 'polite' });
  const input = h('input', { id: 'todo-input', 'data-key': 'todo-input', placeholder: 'What needs doing?', 'aria-label': 'New to-do', required: true, maxlength: 200, oninput: () => {
    const { title, day, time, repeats } = parseQuickAdd(input.value, S.today);
    dated.replaceChildren(...(day && title ? [h('button', { type: 'button', class: 'chip', onclick: () => save('deadlines', { title, due_day: day, due_time: time, repeats }, 'Deadline added') }, `Add as a deadline for ${shortDay(day)}`)] : []));
  } });
  return [
    hero('plan', planSwitch('todo'), h('div', { class: 'stack tight' }, h('h1', {}, 'To-do'), h('p', { class: 'over' }, open.length ? `${open.length} open${done.length ? `, ${done.length} done in the last 30 days` : ''}` : 'Your list is clear')),
      h('div', { class: 'stack tight' }, h('form', { class: 'quick', onsubmit: (e) => { e.preventDefault(); save('todos', { title: input.value }); } }, input, h('button', { class: 'primary' }, 'Add')), dated)),
    pinned.length > 0 && tile('plan', 'star', 'Pinned', null, h('ul', { class: 'list' }, pinned.map(todoItem))),
    others.length ? tile('plan', 'todo', pinned.length ? 'Everything else' : 'To do', null, h('ul', { class: 'list' }, others.map(todoItem)), !pinned.length && h('p', { class: 'small muted' }, 'Star a task to pin it to Today.')) : !pinned.length && nothing('check', 'Your list is clear.'),
    done.length > 0 && h('details', { class: 'tile' }, h('summary', {}, `Done in the last 30 days (${done.length})`), h('ul', { class: 'list' }, done.map(todoItem)))];
}

function editTodo(t) {
  const title = h('input', { value: t.title, required: true, maxlength: 200 }), day = h('input', { type: 'date' });
  openForm(['Edit to-do', 'plan'], [field('Task', title), !t.done_at && field('Due date (optional)', day), !t.done_at && h('p', { class: 'small muted' }, 'With a date, it moves to your deadlines.')], {
    save: () => call('PATCH', 'todos/' + t.id, { title: title.value, due_day: day.value }).then(() => day.value && 'Moved to your deadlines'), remove: () => call('DELETE', 'todos/' + t.id),
  });
}
