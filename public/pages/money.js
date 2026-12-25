import { CATEGORIES } from '../shared/categories.js';
import { toDay } from '../shared/dates.js';
import { field, h, options, toast } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { badge, hero, iconButton, nothing, tile } from '../lib/tiles.js';
import { closeDialog, dialogOpen, openDialog, openForm, whileBusy } from '../lib/dialog.js';
import { fmt, moment, monthName, rupees, shortDay } from '../shared/format.js';
import { paymentsSheet } from '../shared/sheet.js';
import { add, call, LATER, refresh, S, showMonth } from '../lib/store.js';

const total = (rows, direction) => rows.reduce((n, t) => n + (t.direction === direction ? t.amount : 0), 0);
export const spent = () => total(S.transactions, 'out');

export function txItem(t, withDay = true) {
  const about = [t.direction === 'in' ? 'Received' : t.category ?? 'Not labelled', t.note && t.payee, withDay && shortDay(t.day)].filter(Boolean).join(' · ');
  return h('li', { class: 'money' }, h('button', { class: 'row', 'data-key': 'x' + t.id, onclick: () => editTx(t) },
    badge(t.direction === 'in' ? 'received' : t.category ?? 'question'),
    h('span', { class: 'grow' }, h('span', { class: 'title' }, t.note || t.payee || (t.direction === 'in' ? 'Money received' : 'Payment')), h('span', { class: 'small muted' }, about)),
    h('span', { class: 'right num' }, (t.direction === 'in' ? '+' : '') + rupees(t.amount))));
}

/** Spending per category, biggest first. Percentages are always of the whole month, even when only some rows are shown. */
export function categoryBars(limit = Infinity) {
  const sums = {};
  for (const t of S.transactions) if (t.direction === 'out') sums[t.category ?? 'Not labelled'] = (sums[t.category ?? 'Not labelled'] ?? 0) + t.amount;
  const rows = Object.entries(sums).sort((a, b) => b[1] - a[1]);
  const all = spent(), top = rows[0][1];
  return h('ul', { class: 'bars' }, rows.slice(0, limit).map(([name, sum]) => h('li', { class: 'named' }, badge(name === 'Not labelled' ? 'question' : name), h('div', {},
    h('div', { class: 'label' }, h('span', {}, name), h('span', { class: 'num' }, rupees(sum), h('span', { class: 'muted small' }, `  ${Math.round(sum / all * 100)}%`))),
    h('svg', { 'aria-hidden': 'true' }, h('rect', { class: 'fill', width: `${Math.max(sum / top * 100, 2)}%`, height: 8, rx: 4 }))))));
}

/** What is left of this month's budget, or null without one. */
export function budgetLeft() {
  if (!S.budget || S.month !== S.today.slice(0, 7)) return null;
  const left = S.budget - spent(), last = new Date(Date.UTC(Number(S.month.slice(0, 4)), Number(S.month.slice(5)), 0)).toISOString().slice(0, 10);
  const days = Number(last.slice(8)) - Number(S.today.slice(8)) + 1, daily = Math.floor(left / days / 100) * 100;
  return h('div', { class: 'budget stack tight' },
    h('svg', { 'aria-hidden': 'true' }, h('rect', { class: 'track', width: '100%', height: 10, rx: 5 }), h('rect', { class: left < 0 ? 'fill over' : 'fill', width: `${Math.min(spent() / S.budget * 100, 100)}%`, height: 10, rx: 5 })),
    left < 0 ? h('p', { class: 'late num' }, `${rupees(-left)} over your ${rupees(S.budget)} budget`)
      : h('p', { class: 'muted num' }, `${rupees(left)} left of ${rupees(S.budget)}${daily > 0 && days > 1 ? `, about ${rupees(daily)} a day until ${fmt(last, { day: 'numeric', month: 'short' })}` : ''}`));
}

function editBudget() {
  const amount = (value) => h('input', { type: 'number', inputmode: 'decimal', min: '1', step: '0.01', value: value ? String(value / 100) : '' });
  const budget = amount(S.budget), weekly = amount(S.weeklyLimit);
  const paise = (el) => (el.value ? Math.round(Number(el.value) * 100) : null);
  openForm('Budget and limits', [field('Budget for each month in ₹ (optional)', budget), field('FamPay’s weekly limit in ₹ (optional)', weekly),
    h('p', { class: 'small muted' }, 'FamPay only says how much is left each week. With your limit, LIFE OS can also work out the first payment after it resets.')],
  { save: () => call('PATCH', 'settings', { budget: paise(budget), weeklyLimit: paise(weekly) }) });
}

/** Payments for Excel or Google Sheets: the month on screen, or all of them. */
function chooseDownload() {
  const save = (name, payments) => {
    h('a', { href: URL.createObjectURL(new Blob([paymentsSheet(payments)], { type: 'text/csv' })), download: `life-os-payments${name}.csv` }).click();
    closeDialog();
  };
  const everything = () => whileBusy(async () => {
    try {
      const { transactions } = await call('GET', 'export');
      if (transactions.length) save('', transactions); else toast('No payments to download yet');
    } catch (e) { toast(e.message); }
  });
  openDialog(['Download your payments', 'money'], h('p', { class: 'muted' }, 'You get a file that opens in Excel or Google Sheets.'),
    h('div', { class: 'actions' }, S.transactions.length > 0 && h('button', { type: 'button', class: 'primary', onclick: () => save('-' + S.month, S.transactions) }, monthName(S.month)),
      h('button', { type: 'button', onclick: everything }, 'All payments')));
}

/** How this month compares with the one before, over the same number of days. */
export function comparison() {
  if (!S.previousSpent || !spent()) return null;
  const gap = spent() - S.previousSpent;
  const than = S.month === S.today.slice(0, 7) ? 'by this day last month' : `in ${monthName(S.previousMonth, { month: 'long' })}`;
  return h('p', { class: 'muted num' }, gap === 0 ? `The same as ${than}` : `${rupees(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'} than ${than}`);
}

/** Payments with something to ask about, the newest first. Those without an amount are the ones FamPay gave no way to work out. */
export const toLabel = () => [...(S.unknown ?? []).map((c) => ({ ...c, key: 'c' + c.id, note: '' })), ...S.unlabelled.map((t) => ({ ...t, key: t.id }))].sort((a, b) => (a.at < b.at ? 1 : -1));
export const question = (t) => (t.amount ? `What was ${rupees(t.amount)} for?` : 'How much did you pay?');

export function moneyPage() {
  const out = S.transactions.filter((t) => t.direction === 'out');
  const received = total(S.transactions, 'in');
  const step = (n) => { const d = new Date(S.month + '-15T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); showMonth(d.toISOString().slice(0, 7)); };
  const days = new Map();
  for (const t of S.transactions) days.set(t.day, [...(days.get(t.day) ?? []), t]);
  const asks = toLabel(), n = asks.length, regular = regularTile(), year = yearTile();
  return [
    hero('money', h('div', { class: 'head' }, h('div', { class: 'steps-by' },
      iconButton('left', 'Previous month', { 'data-key': 'prev', onclick: () => step(-1) }), h('h1', {}, monthName(S.month)),
      iconButton('right', 'Next month', { 'data-key': 'next', disabled: S.month >= S.today.slice(0, 7), onclick: () => step(1) })),
    h('button', { class: 'primary', onclick: () => editTx() }, icon('plus'), 'Add payment')),
    h('div', { class: 'split' }, h('div', { class: 'stack tight' }, h('p', { class: 'over' }, 'Spent'), h('p', { class: 'total num' }, rupees(spent())), budgetLeft(), comparison(),
      received > 0 && h('p', { class: 'muted num' }, `${rupees(received)} received`),
      S.balance && S.month === S.today.slice(0, 7) && h('p', { class: 'muted num' }, `${rupees(S.balance.amount)} left this week in FamPay, as of ${moment(S.balance.at)}`),
      h('div', { class: 'chips' }, h('button', { class: 'chip', onclick: editBudget }, icon('budget'), S.budget ? 'Change budget and limits' : 'Set a budget'), h('button', { class: 'chip', onclick: chooseDownload }, icon('download'), 'Download'))),
    out.length > 0 && dayChart(out))),
    n > 0 && h('div', { class: 'ask' }, badge('question'), h('div', { class: 'grow' }, h('p', { class: 'title' }, n === 1 ? question(asks[0]) : `${n} payments need a label`),
      n === 1 && asks[0].payee && h('p', { class: 'small muted' }, 'Paid to ' + asks[0].payee)), h('button', { class: 'primary', onclick: () => ask() }, n === 1 && !asks[0].amount ? 'Add' : 'Label')),
    h('div', { class: out.length || regular || year || S.unread.length ? 'cols' : '' },
      h('div', { class: 'stack wide' }, out.length > 0 && tile('money', null, 'Where it went', null, categoryBars()), regular, year,
        S.unread.length > 0 && h('details', { class: 'tile last-on-phone' }, h('summary', {}, `Phone messages not counted as payments (${S.unread.length})`),
          h('ul', { class: 'list' }, S.unread.map((c) => h('li', { class: 'wrap' }, h('span', { class: 'grow small' }, c.raw),
            h('button', { onclick: () => editTx({ day: toDay(new Date(c.created_at)) }) }, 'Add as payment')))))),
      tile('money', null, 'Payments', days.size > 0 && h('span', { class: 'small muted num' }, String(S.transactions.length)), days.size ? [...days].map(([day, items]) => {
        const sum = total(items, 'out');
        return h('div', { class: 'stack tight' }, h('h3', { class: 'day small' }, shortDay(day), sum > 0 && h('span', { class: 'num' }, rupees(sum))), h('ul', { class: 'list' }, items.map((t) => txItem(t, false))));
      }) : nothing('money', ['No payments this month. Add one above, or ', h('a', { href: '#connect' }, 'connect your phone'), ' and they add themselves.'])))];
}

/** What comes back every month, with the next one first. */
function regularTile() {
  if (!S.regular?.length) return null;
  const when = (day) => (day === S.today ? 'Expected today' : `${day < S.today ? 'Was expected' : 'Next'} around ${shortDay(day)}`);
  return tile('money', null, 'Regular payments', h('span', { class: 'small muted num' }, `About ${rupees(S.regular.reduce((sum, r) => sum + r.amount, 0))} a month`),
    h('ul', { class: 'list' }, S.regular.map((r) => h('li', {}, badge(r.category ?? 'repeat'),
      h('div', { class: 'grow' }, h('p', { class: 'title clamp' }, r.name || 'Subscription'), h('p', { class: 'small muted' }, when(r.next))),
      h('span', { class: 'right num' }, rupees(r.amount))))));
}

/** A bar for each of the last twelve months. Choosing one opens it. */
function yearTile() {
  const first = new Date(S.today.slice(0, 7) + '-01T00:00:00Z'), known = new Map((S.year ?? []).map((m) => [m.month, m.spent]));
  if (known.size < 2) return null;
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(first); d.setUTCMonth(d.getUTCMonth() - 11 + i); return d.toISOString().slice(0, 7); });
  const most = Math.max(...known.values()), before = months.slice(0, 11).filter((m) => known.has(m)), usual = before.reduce((sum, m) => sum + known.get(m), 0) / before.length;
  return tile('money', null, 'The last 12 months', h('span', { class: 'small muted num' }, `Usually ${rupees(Math.round(usual / 100) * 100)} a month`),
    h('div', { class: 'year' }, months.map((m) => {
      const sum = known.get(m) ?? 0, name = monthName(m, { month: 'short' });
      return h('button', { type: 'button', 'data-key': 'm' + m, 'aria-current': m === S.month && 'true', title: `${monthName(m)}: ${rupees(sum)}`, onclick: () => showMonth(m) },
        h('span', { class: 'bar' }, h('i', { style: { '--part': sum / most } })), h('span', { class: 'small' }, name, h('span', { class: 'sr' }, ` ${m.slice(0, 4)}: ${sum ? rupees(sum) : 'nothing spent'}`)));
    })));
}

function dayChart(out) {
  const count = new Date(Date.UTC(Number(S.month.slice(0, 4)), Number(S.month.slice(5)), 0)).getUTCDate();
  const sums = Array(count).fill(0);
  for (const t of out) sums[Number(t.day.slice(8)) - 1] += t.amount;
  const max = Math.max(...sums), W = 100 / count;
  const text = (i) => `${shortDay(`${S.month}-${String(i + 1).padStart(2, '0')}`)}: ${rupees(sums[i])}`;
  const rest = `Highest day, ${text(sums.indexOf(max))}`;
  const readout = h('p', { class: 'readout small muted num' }, rest);
  return h('div', { class: 'days' }, readout,
    h('svg', { role: 'img', 'aria-label': `Spending per day. ${rest}`, onpointerleave: () => { readout.textContent = rest; } },
      sums.map((v, i) => {
        const height = v ? Math.max(v / max * 140, 3) : 0;
        const show = () => { readout.textContent = text(i); };
        return h('g', { onpointerenter: show, onclick: show }, h('rect', { class: 'hit', x: `${i * W}%`, y: 0, width: `${W}%`, height: 149 }),
          v > 0 && h('rect', { class: 'fill', x: `${i * W + W * .14}%`, y: 149 - height, width: `${W * .72}%`, height, rx: 3 }));
      }), h('line', { class: 'base', x1: 0, x2: '100%', y1: 149.5, y2: 149.5 })),
    h('div', { class: 'axis small muted num' }, h('span', {}, '1'), h('span', {}, String(Math.ceil(count / 2))), h('span', {}, String(count))));
}

export function editTx(t = {}) {
  const amount = h('input', { type: 'number', inputmode: 'decimal', min: '0.01', step: '0.01', required: true, value: t.amount ? String(t.amount / 100) : '' });
  const direction = h('select', {}, h('option', { value: 'out' }, 'Spent'), h('option', { value: 'in' }, 'Received'));
  direction.value = t.direction ?? 'out';
  const category = h('select', {}, h('option', { value: '' }, 'Not labelled'), options(CATEGORIES));
  category.value = t.category ?? '';
  const categoryField = field('Category', category);
  const sync = () => { categoryField.hidden = direction.value === 'in'; };
  direction.addEventListener('change', sync); sync();
  const payee = h('input', { value: t.payee ?? '', maxlength: 80 });
  const note = h('input', { value: t.note ?? '', maxlength: 200 });
  const day = h('input', { type: 'date', value: t.day ?? S.today, required: true });
  const data = () => ({ amount: Math.round(Number(amount.value) * 100), direction: direction.value, category: category.value, payee: payee.value, note: note.value, day: day.value });
  openForm([t.id ? 'Edit payment' : 'New payment', 'money'], [
    h('div', { class: 'pair' }, field('Amount (₹)', amount), field('Type', direction)), categoryField,
    field('What was it for? (optional)', note), h('div', { class: 'pair' }, field('Paid to or from', payee), field('Date', day))],
  {
    save: () => (t.id ? call('PATCH', 'transactions/' + t.id, data()) : add('transactions', data()).then((waits) => waits && LATER)),
    remove: t.id && (() => call('DELETE', 'transactions/' + t.id)),
  });
}

/** The question after every payment. One tap on a category saves it and moves to the next. */
export function ask(skipped = new Set()) {
  const t = toLabel().find((x) => !skipped.has(x.key));
  if (!t) return closeDialog();
  const usual = S.habits[t.payee];
  const order = usual ? [usual, ...CATEGORIES.filter((c) => c !== usual)] : CATEGORIES;
  const note = h('input', { value: t.note, maxlength: 200, placeholder: 'Lunch with Asha' });
  const amount = !t.amount && h('input', { type: 'number', inputmode: 'decimal', min: '0.01', step: '0.01', required: true });
  const answer = (send) => whileBusy(async () => {
    try { await send(); } catch (e) { toast(e.message); if (e.status !== 404) return; } // 404: FamPay's email has answered it meanwhile
    await refresh();
    if (dialogOpen()) ask(skipped);
  });
  const save = (category) => {
    if (!amount) return answer(() => call('PATCH', 'transactions/' + t.id, { ...t, category, note: note.value }));
    if (amount.reportValidity()) answer(() => call('POST', 'transactions', { capture: t.id, amount: Math.round(Number(amount.value) * 100), direction: 'out', category, note: note.value, day: toDay(new Date(t.at)) }));
  };
  openDialog([question(t), 'money'],
    h('p', { class: 'muted' }, [t.payee && 'Paid to ' + t.payee, moment(t.at)].filter(Boolean).join(', ')),
    amount && h('p', { class: 'small muted' }, 'FamPay didn’t say, and there is no earlier message this week to work it out from. Your next payments fill in by themselves.'),
    amount && field('Amount (₹)', amount),
    field('Note (optional)', note),
    h('div', { class: 'stack' }, h('p', { class: 'small muted', id: 'tap' }, 'Tap a category to save.'),
      h('div', { class: 'choices' }, h('div', { class: 'group', role: 'group', 'aria-labelledby': 'tap' }, order.map((c) => h('button', { type: 'button', class: c === usual && 'primary', onclick: () => save(c) }, icon(c), c))),
        h('button', { type: 'button', class: 'plain', onclick: () => ask(new Set([...skipped, t.key])) }, 'Ask me later'))),
    amount && h('div', { class: 'actions' }, h('button', { type: 'button', onclick: () => answer(() => call('POST', 'transactions', { capture: t.id, none: true })) }, 'It wasn’t a payment')));
}
