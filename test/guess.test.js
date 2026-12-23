import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarFile, readCalendar } from '../src/calendar.js';
import { nextTime, parseQuickAdd } from '../public/shared/dates.js';
import { guess } from '../public/shared/guess.js';

const TODAY = '2026-12-23'; // a Wednesday
test('one box for anything', () => {
  const first = (text) => guess(text, TODAY)[0];
  const cases = { 'OS quiz friday 10am': 'deadline', 'submit DBMS assignment 28 dec': 'deadline', '120 lunch': 'payment', '₹1,250.50 for books': 'payment', 'paid 40 to auto': 'payment', 'spent rs 90 on chai': 'payment',
    'buy printer paper': 'todo', 'call home': 'todo', 'options pricing': 'search', 'that website about calligraphy': 'search', 'when does the mess close?': 'search', 'https://a.com/x read this': 'memory',
    'black scholes': 'search', '3blue1brown': 'search', 'pay hostel fee 5 jan': 'deadline', 'pay ₹500 to Asha tomorrow': 'payment', '2 eggs tomorrow': 'deadline' };
  for (const [text, want] of Object.entries(cases)) assert.equal(first(text).type, want, text);
  assert.deepEqual(first('₹1,250.50 for books'), { type: 'payment', amount: 125050, note: 'books' });
  assert.deepEqual(first('paid 40 to auto'), { type: 'payment', amount: 4000, note: 'auto' });
  assert.deepEqual(first('OS quiz friday 10am'), { type: 'deadline', title: 'OS quiz', due_day: '2026-12-25', due_time: '10:00', repeats: '' });
  assert.deepEqual(first('I will pass the viva tomorrow, 80% sure'), { type: 'prediction', prediction: 'I will pass the viva tomorrow', confidence: 80, review_day: '2026-12-24' });
  assert.deepEqual(first('I’m 95% sure that it rains'), { type: 'prediction', prediction: 'it rains', confidence: 99, review_day: '2026-12-30' });
  const sure = { '80% the match is cancelled': ['the match is cancelled', 80], '90% I’ll finish early': ['I’ll finish early', 90], 'It rains on the last day, 70%': ['It rains on the last day', 70], 'India wins it (60%)': ['India wins it', 60], '100% sure we win': ['we win', 99], 'I’ll score above 80% in maths, 70% sure': ['I’ll score above 80% in maths', 70] };
  for (const [text, [prediction, confidence]] of Object.entries(sure)) assert.deepEqual([first(text).prediction, first(text).confidence], [prediction, confidence], text);
  for (const not of ['50% off shoes till friday', '30% chance of rain', '75% attendance by friday', 'score 80%', 'Got 85% in DBMS', 'I’ll score above 80%', 'Attendance 75% minimum friday', '80% done with the lab record', '60% assignment weightage']) assert.notEqual(first(not).type, 'prediction', not);
  assert.deepEqual(guess('buy milk', TODAY).map((x) => x.type), ['todo', 'memory', 'search'], 'the others stay on offer');
  assert.deepEqual(guess('  ', TODAY), []);
});
test('repeating', () => {
  assert.deepEqual(parseQuickAdd('Lab record every monday 5pm', TODAY), { title: 'Lab record', day: '2026-12-28', time: '17:00', repeats: 'week' });
  assert.deepEqual(parseQuickAdd('Rent 5 jan monthly', TODAY), { title: 'Rent', day: '2027-01-05', time: null, repeats: 'month' });
  assert.equal(parseQuickAdd('Weekly report friday', TODAY).title, 'Weekly report');
  assert.equal(nextTime('2026-12-21', 'week', TODAY), '2026-12-28');
  assert.equal(nextTime('2026-12-28', 'week', TODAY), '2027-01-04', 'finished early');
  assert.equal(nextTime('2026-11-02', 'week', TODAY), '2026-12-28', 'missed ones are skipped');
  assert.equal(nextTime('2027-01-31', 'month', '2027-01-31'), '2027-02-28');
  assert.equal(nextTime('2026-10-31', 'month', TODAY), '2026-12-31');
});
const event = (fields) => `BEGIN:VEVENT\r\n${Object.entries({ UID: fields.SUMMARY + '@m', ...fields }).map(([k, v]) => `${k}:${v}`).join('\r\n')}\r\nEND:VEVENT\r\n`;
test('reading a college calendar', () => {
  const file = 'BEGIN:VCALENDAR\r\n' + [
    { SUMMARY: 'Assignment 2 is due', CATEGORIES: 'CS F212', DTSTART: '20261228T182900Z', URL: 'https://moodle.example/mod/1' },
    { SUMMARY: 'Quiz\\, week 3 clo\r\n ses', 'DTSTART;TZID=Asia/Kolkata': '20270102T090000' },
    { SUMMARY: 'Quiz opens', DTSTART: '20270101T090000Z' }, { SUMMARY: 'Holiday form', 'DTSTART;VALUE=DATE': '20270105', URL: 'javascript:alert(1)' },
    { SUMMARY: 'Lecture', DTSTART: '20270103T040000Z', RRULE: 'FREQ=WEEKLY' }, { SUMMARY: 'Old', DTSTART: '20250103T040000Z' },
    { SUMMARY: 'Off', DTSTART: '20270103T040000Z', STATUS: 'CANCELLED' }, { SUMMARY: 'Ours', UID: 'deadline-4@life-os', DTSTART: '20270103T040000Z' }].map(event).join('') + 'END:VCALENDAR';
  assert.deepEqual(readCalendar(file, '2026-12-22', '2027-07-01').map(({ uid, ...e }) => e), [
    { title: 'CS F212: Assignment 2', day: '2026-12-28', time: '23:59', link: 'https://moodle.example/mod/1' },
    { title: 'Quiz, week 3', day: '2027-01-02', time: '09:00', link: null },
    { title: 'Holiday form', day: '2027-01-05', time: null, link: null }]);
});
test('writing a calendar others can read', async () => {
  const rows = [{ id: 1, title: 'OS quiz; bring ID, pen', due_day: '2026-12-28', due_time: '10:00', notes: 'Room 5\nSit in front', created_at: '2026-12-23T01:02:03.456Z' }, { id: 2, title: 'परीक्षा का फ़ॉर्म भरना और जमा करना कॉलेज में', due_day: '2026-12-31', due_time: null, notes: '', created_at: '2026-12-23T01:02:03.456Z' }];
  const text = await (await calendarFile({ prepare: () => ({ bind: () => ({ all: async () => ({ results: rows }) }) }) }, 1, 'https://x.example')).text();
  assert.match(text, /DTSTART:20261228T043000Z\r\nDURATION:PT15M/); assert.match(text, /SUMMARY:OS quiz\\; bring ID\\, pen\r\n/); assert.match(text, /DESCRIPTION:Room 5\\nSit in front/);
  assert.match(text, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101/);
  for (const line of text.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.equal(readCalendar(text.replaceAll('@life-os', '@else'), '2026-12-01', '2027-02-01')[1].title, rows[1].title, 'survives a round trip');
});
