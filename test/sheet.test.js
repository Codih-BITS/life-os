import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentsSheet } from '../public/shared/sheet.js';

const HEAD = '\uFEFFDate,Spent or received,Amount,Category,Paid to or from,Note\r\n';
const pay = (more) => ({ day: '2026-12-20', at: '2026-12-20T06:00:00.000Z', direction: 'out', amount: 4950, category: 'Food', payee: '', note: '', ...more });
const row = (more) => { const sheet = paymentsSheet([pay(more)]); assert.ok(sheet.startsWith(HEAD)); return sheet.slice(HEAD.length); };

test('payments, oldest first', () => {
  const sheet = paymentsSheet([pay({ note: 'Lunch' }), pay({ at: '2026-12-20T03:00:00.000Z', amount: 120000, category: null, payee: 'Asha' }), pay({ day: '2026-12-01', direction: 'in', category: null, amount: 5, payee: 'माँ' })]);
  assert.equal(sheet, HEAD + '2026-12-01,Received,0.05,,माँ,\r\n2026-12-20,Spent,1200.00,Not labelled,Asha,\r\n2026-12-20,Spent,49.50,Food,,Lunch\r\n');
  assert.equal(paymentsSheet([]), HEAD);
});
test('text that would break the table', () => {
  assert.equal(row({ payee: 'Rao, Sons', note: 'the "big" one\nand more' }), '2026-12-20,Spent,49.50,Food,"Rao, Sons","the ""big"" one\nand more"\r\n');
});
test('text that a spreadsheet would run', () => {
  for (const start of ['=', '+', '-', '@', '\t']) assert.equal(row({ note: start + '1' }), `2026-12-20,Spent,49.50,Food,,'${start}1\r\n`);
  assert.equal(row({ note: '=HYPERLINK("http://x.y","a")' }), '2026-12-20,Spent,49.50,Food,,"\'=HYPERLINK(""http://x.y"",""a"")"\r\n');
  assert.equal(row({ note: '2-1 @ home' }), '2026-12-20,Spent,49.50,Food,,2-1 @ home\r\n');
});
