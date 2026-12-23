// Payments as CSV, the plain kind of table that Excel and Google Sheets open.

/** Quotes keep a comma or a line break inside its cell. The ' stops a spreadsheet from running someone's text as a formula. */
function cell(value) {
  const text = /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Oldest first. Without the \uFEFF at the start, Excel shows Hindi and other scripts as odd characters. */
export function paymentsSheet(transactions) {
  const rows = transactions.toSorted((a, b) => a.day.localeCompare(b.day) || a.at.localeCompare(b.at)).map((t) => [
    t.day, t.direction === 'in' ? 'Received' : 'Spent', (t.amount / 100).toFixed(2), cell(t.direction === 'in' ? '' : t.category ?? 'Not labelled'), cell(t.payee), cell(t.note)]);
  return '\uFEFF' + [['Date', 'Spent or received', 'Amount', 'Category', 'Paid to or from', 'Note'], ...rows].map((row) => row.join(',') + '\r\n').join('');
}
