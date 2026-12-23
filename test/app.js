// LIFE OS with a stand-in for the AI model that reads pictures and answers questions, because AI models do not run on one's own computer. What it says about a picture depends on a word hidden in it.
import app from '../src/index.js';

const day = new Date(Date.now() + 330 * 60000 + 5 * 864e5).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const FORM = `**TITLE:** "Hostel no-dues form."\n\n**ABOUT:** A photo of a notice about clearing hostel dues.\n\n**TEXT:** OFFICE OF THE WARDEN\nGet the warden's signature and hand in the form.\nLast date: ${day}, 5 PM`;

/** Repeats the first line, in the notes it was given, that has the longest word of the question. */
function reply(text) {
  const [given, asked] = text.split('\n\nQuestion: '), question = asked.split('\n')[0];
  if (question.startsWith('Busy')) throw new Error('3040: Capacity temporarily exceeded, please try again.');
  const word = question.match(/[a-z]+/gi).reduce((a, b) => (b.length > a.length ? b : a)).toLowerCase(), notes = given.split(/\n\n(?=\[\d+\] )/).map((note) => note.split('\n'));
  const n = notes.findIndex((lines) => lines.some((line) => line.toLowerCase().includes(word)));
  return n < 1 ? 'NOT FOUND' : `It says: ${notes[n].findLast((line) => line.toLowerCase().includes(word)).slice(0, 150)} [${n}]. Nothing else does [${n}, 99].`;
}

const AI = { async run(model, { messages }) {
  if (!messages) throw new Error('There is no AI here'); // so searches go by words alone
  if (messages[0].role === 'system') return { choices: [{ message: { content: reply(messages[1].content) } }] };
  const { url } = messages[0].content.find((c) => c.type === 'image_url').image_url;
  if (url.includes('BUSY')) throw new Error('3036: You have used up your daily free allocation of 10,000 neurons');
  if (url.includes('BLANK')) return { choices: [{ message: { content: 'Sorry, I see nothing.' } }] };
  return { choices: [{ message: { content: FORM } }] };
} };

/** The browser checks all run at once as one person, who would soon be told to slow down. */
const given = (env) => ({ ...env, AI, ...(env.TEST_NO_LIMIT && { LIMITER: { limit: async () => ({ success: true }) } }) });

export default {
  fetch: (request, env, ctx) => app.fetch(request, given(env), ctx),
  scheduled: (event, env, ctx) => app.scheduled(event, given(env), ctx),
};
