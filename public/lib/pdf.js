// Reads the words out of a PDF on this device. The file itself is never uploaded.
import * as pdfjs from '/vendor/pdf.min.mjs';
import { ENOUGH, made, nameOf } from './files.js';
import { tidy } from './passages.js';

pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs';

/** onpage(page, of) is called as the pages are read. */
export async function readPdf(file, onpage) {
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), useWasm: false, verbosity: 0 });
  try {
    const doc = await task.promise, pages = [];
    for (let size = 0; pages.length < doc.numPages && size < ENOUGH; size += pages.at(-1).length) {
      onpage(pages.length + 1, doc.numPages);
      const { items } = await (await doc.getPage(pages.length + 1)).getTextContent();
      pages.push(items.map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : '')).join('').replace(/[ \t]+/g, ' '));
    }
    if (pages.join('').replace(/\s/g, '').length < 20) throw new Error('This PDF is made of pictures, so there are no words to search. Save a note describing it instead.');
    const { info } = await doc.getMetadata().catch(() => ({ info: {} }));
    return made(file, tidy(pages), { title: titleFor(info?.Title, file), unit: 'page', of: doc.numPages });
  } catch (e) {
    if (e.name === 'PasswordException') throw new Error('This PDF is locked with a password.');
    if (e.name === 'InvalidPDFException') throw new Error('This file is damaged or not a PDF.');
    throw e;
  } finally { await task.destroy(); }
}

/** The title written inside the file, unless a program filled it in with something useless. */
function titleFor(inside, file) {
  const own = (inside ?? '').trim();
  const useless = own.length < 6 || own.length > 150 || /^(microsoft|untitled|document|slide|powerpoint|presentation)|\.(docx?|pptx?|tex|dvi|pdf|indd)$/i.test(own);
  return useless ? nameOf(file) : own;
}
