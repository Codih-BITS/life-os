// One box that adds or finds anything. It shows what it will do before you press Enter.
import { guess } from '../shared/guess.js';
import { clock, rupees, shortDay } from '../shared/format.js';
import { h, toast } from './dom.js';
import { icon } from './icons.js';
import { closeDialog, openDialog } from './dialog.js';
import { add, LATER, refresh, S } from './store.js';
import { readNew, searchFor } from '../pages/memory.js';
import { ask } from '../pages/money.js';

const LABEL = {
  prediction: (x) => `Add prediction, ${x.confidence}% sure, to check on ${shortDay(x.review_day)}`,
  deadline: (x) => `Add deadline for ${shortDay(x.due_day)}${x.due_time ? ', ' + clock(x.due_time) : ''}${x.repeats ? `, then every ${x.repeats}` : ''}`,
  payment: (x) => `Add payment of ${rupees(x.amount)}`,
  todo: () => 'Add to-do', memory: () => 'Save to Memory', search: () => 'Search',
};
const SAVE = {
  prediction: (x) => ['decisions', x, 'Prediction added'],
  deadline: (x) => ['deadlines', x, 'Deadline added'],
  payment: (x) => ['transactions', { ...x, direction: 'out', day: S.today }, 'Payment added'],
  todo: (x) => ['todos', x, 'Added to your to-dos'],
  memory: (x) => ['memories', x, 'Saved to Memory'],
};
let typed = ''; // survives a redraw of the page

function box(placeholder) {
  const hint = h('p', { class: 'hint small muted', id: 'quick-hint' }, 'A deadline like “OS quiz friday 10am”, a payment like “120 lunch”, a prediction like “80% sure I’ll pass the viva”, a to-do, a link, or a few words to search for.');
  const choices = h('div', { class: 'chips' }), said = h('p', { class: 'sr', 'aria-live': 'polite' });
  const input = h('input', { value: typed, maxlength: 2000, required: true, autocomplete: 'off', enterkeyhint: 'go', placeholder, 'aria-label': 'Add or find anything', 'aria-describedby': 'quick-hint', 'data-key': 'quick' });
  let options = [], timer;
  const draw = () => {
    options = guess(input.value, S.today);
    hint.hidden = options.length > 0;
    choices.replaceChildren(...options.map((x, i) => h('button', { type: 'button', class: i ? 'chip' : 'chip primary', onclick: () => run(x) }, LABEL[x.type](x))));
    clearTimeout(timer); // read out once the typing pauses
    timer = setTimeout(() => { said.textContent = options.length ? `Enter: ${LABEL[options[0].type](options[0])}` : ''; }, 700);
  };
  // Stopped here so that closing the pop-up does not ask about discarding it: the text is kept anyway.
  input.addEventListener('input', (e) => { e.stopPropagation(); typed = input.value; draw(); });

  async function run({ type, ...data }) {
    if (type === 'search') {
      typed = '';
      closeDialog();
      searchFor(data.q);
      if (location.hash === '#memory') refresh(); else location.hash = 'memory';
      return;
    }
    const [list, item, message] = SAVE[type](data), sent = input.value;
    choices.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      const waits = await add(list, item);
      if (input.value === sent) typed = input.value = ''; // unless the next one is being typed already
      closeDialog();
      toast(waits ? LATER : message);
      await refresh();
      if (type === 'payment' && !waits) ask(); // straight on to the category
      if (type === 'memory' && !waits) readNew();
    } catch (e) { toast(e.message); draw(); }
  }
  draw();
  return h('form', { class: 'anything', onsubmit: (e) => { e.preventDefault(); if (options.length) run(options[0]); } }, h('div', { class: 'find' }, icon('plus'), input), hint, choices, said);
}

export const quickBox = () => box('Add or find anything');
export const openQuick = () => openDialog('Add or find anything', box('OS quiz friday 10am'));
