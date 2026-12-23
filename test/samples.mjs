// Small files the tests feed to LIFE OS.
import { crc32, deflateRawSync, deflateSync } from 'node:zlib';

/** A picture of one colour. */
export function png(width, height, colour) {
  const chunk = (name, data) => { const all = Buffer.concat([Buffer.from(name), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(all)); return Buffer.concat([size, all, sum]); };
  const head = Buffer.alloc(13), row = Buffer.concat([Buffer.alloc(1), ...Array(width).fill(Buffer.from(colour))]);
  head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head.set([8, 2], 8);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

/** A real zip. entries: { name: text } */
export function zip(entries) {
  const files = [], list = [];
  let at = 0;
  for (const [name, text] of Object.entries(entries)) {
    const raw = Buffer.from(text), packed = deflateRawSync(raw), called = Buffer.from(name), about = Buffer.alloc(26);
    [[20, 0], [0x800, 2], [8, 4]].forEach(([v, i]) => about.writeUInt16LE(v, i));
    [[crc32(raw), 10], [packed.length, 14], [raw.length, 18]].forEach(([v, i]) => about.writeUInt32LE(v, i));
    about.writeUInt16LE(called.length, 22);
    files.push(Buffer.from('PK\x03\x04'), about, called, packed);
    const end = Buffer.alloc(14); end.writeUInt32LE(at, 10);
    list.push(Buffer.from('PK\x01\x02\x14\x00'), about, end, called);
    at += 30 + called.length + packed.length;
  }
  const names = Buffer.concat(list), end = Buffer.alloc(18), count = Object.keys(entries).length;
  end.writeUInt16LE(count, 4); end.writeUInt16LE(count, 6); end.writeUInt32LE(names.length, 8); end.writeUInt32LE(at, 12);
  return Buffer.concat([...files, names, Buffer.from('PK\x05\x06'), end]);
}

const note = (title, textContent, more = {}) => JSON.stringify({ color: 'DEFAULT', isTrashed: false, isPinned: false, isArchived: false, title, textContent, userEditedTimestampUsec: 1735000000000000, createdTimestampUsec: 1700000000000000, ...more });
/** What takeout.google.com gives for Google Keep and YouTube. */
export const takeout = zip({
  'Takeout/archive_browser.html': '<html></html>',
  'Takeout/Keep/Labels.txt': 'Hostel\n',
  'Takeout/Keep/Mess timings.json': note('Mess timings', 'Breakfast 7:30 to 9:15\nMenu: https://mess.example/menu', { labels: [{ name: 'Hostel life' }, { name: 'Food' }] }),
  'Takeout/Keep/Mess timings.html': '<html>Mess timings</html>',
  'Takeout/Keep/2023-11-14T22_13_20.000+05_30.json': note('', undefined, { textContent: undefined, listContent: [{ text: 'Extension cord', isChecked: true }, { text: 'Bucket', isChecked: false }] }),
  'Takeout/Keep/A page.json': note('Kreb cycle drawn', 'https://bio.example/krebs', { annotations: [{ source: 'WEBLINK', title: 'Krebs', url: 'https://bio.example/krebs' }] }),
  'Takeout/Keep/Old.json': note('Old bus times', 'Last bus 9 pm', { isArchived: true }),
  'Takeout/Keep/Bin.json': note('Thrown away', 'Nobody should see this', { isTrashed: true }),
  'Takeout/Keep/Empty.json': note('', ''),
  'Takeout/YouTube and YouTube Music/playlists/playlists.csv': 'Playlist ID,Add new videos to top,Playlist Title (Original)\nPLabc,False,Exam prep\n',
  'Takeout/YouTube and YouTube Music/playlists/Exam prep-videos.csv': 'Video ID,Playlist Video Creation Timestamp\naBcDeFgHiJk,2024-01-02T10:00:00+00:00\n_1234567890,2024-02-03T10:00:00+00:00\n',
  'Takeout/YouTube and YouTube Music/subscriptions/subscriptions.csv': 'Channel Id,Channel Url,Channel Title\nUC1234567890123456789012,http://x,Y\n',
});

const xml = (tag, p, t, paragraphs) => `<?xml version="1.0"?><${tag} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${paragraphs.map((x) => `<${p}>${x.replace('\f', '').split('|').map((run) => `<${t}>${run}</${t}>`).join('')}${x.includes('\f') ? '<w:lastRenderedPageBreak/>' : ''}</${p}>`).join('')}</${tag}>`;
/** Word and PowerPoint documents, as far as their words go. A "|" splits a paragraph the way formatting does, and "\f" starts a page. */
export const docx = (paragraphs) => zip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': xml('w:document', 'w:p', 'w:t', paragraphs) });
/** An Excel file. Words are kept once and pointed at, and numbers are written as they are. */
export function xlsx(sheets) {
  const words = [...new Set(sheets.flat(2).filter((x) => typeof x === 'string'))], ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const cell = (x) => (typeof x === 'string' ? `<c t="s"><v>${words.indexOf(x)}</v></c>` : `<c><v>${x}</v></c>`);
  return zip({ '[Content_Types].xml': '<Types/>', 'xl/sharedStrings.xml': `<sst ${ns}>${words.map((w) => `<si><t>${w}</t></si>`).join('')}</sst>`,
    ...Object.fromEntries(sheets.map((rows, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet ${ns}><sheetData>${rows.map((r) => `<row>${r.map(cell).join('')}</row>`).join('')}</sheetData></worksheet>`])) });
}
export const pptx = (slides) => zip(Object.fromEntries(slides.map((s, i) => [`ppt/slides/slide${i + 1}.xml`, xml('w:sld', 'a:p', 'a:t', s)])));

/** A real, valid PDF with one line of text per entry, one page per list. */
export function pdf(pages, title = '') {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Title (${title}) >>`];
  for (const lines of pages) {
    const text = `BT /F1 10 Tf 72 760 Td 11 TL ${lines.map((l) => `(${l}) Tj T*`).join(' ')} ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`, `<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  }
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const start = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return start; });
  const table = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${table}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

/** A calendar like the one a college site gives out. events: [[id, title, 'YYYY-MM-DD', course]], due at 11:59 pm in India. */
export const calendar = (events) => `BEGIN:VCALENDAR\r\n${events.map(([id, title, day, course]) => `BEGIN:VEVENT\r\nUID:${id}@moodle.example\r\nSUMMARY:${title} is due\r\nCATEGORIES:${course}\r\nDTSTART:${day.replaceAll('-', '')}T182900Z\r\nEND:VEVENT\r\n`).join('')}END:VCALENDAR\r\n`;

/** A web page that never says in its title or description what it is really about. */
export const article = (path) => `<!doctype html><html><head><title>Notes from ${path.replace(/\W+/g, ' ').trim()}</title><script>const a = '<body><p>Not part of the article, just some code in the page.</p>';</script></head>
<body><nav><p>Home, about us and other things from the menu of this site.</p></nav><p>Kingfishers dive from a branch and fold their wings just before they reach the water.</p></body></html>`;

export const bookmarks = Buffer.from(`<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE><H1>Bookmarks</H1>
<DL><p>
  <DT><H3 ADD_DATE="1700000000" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
  <DL><p>
    <DT><A HREF="https://news.example/" ADD_DATE="1700000001" ICON="data:image/png;base64,AAAA">Daily news &amp; more</A>
    <DT><H3 ADD_DATE="1700000002">Machine Learning</H3>
    <DL><p>
      <DT><A HREF="https://ml.example/backprop" ADD_DATE="1700000003">Backpropagation step by step</A>
      <DT><A HREF="https://ml.example/attention" ADD_DATE="1700000004">Attention illustrated</A>
      <DT><A HREF="javascript:alert(1)" ADD_DATE="1700000005">A bookmarklet</A>
    </DL><p>
    <DT><H3 ADD_DATE="1700000006">Old stuff</H3>
    <DL><p>
      <DT><A HREF="https://old.example/" ADD_DATE="1700000007">Forgotten page</A>
    </DL><p>
  </DL><p>
</DL><p>`);
