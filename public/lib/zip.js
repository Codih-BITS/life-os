// Puts files together into one zip, for "Download my data". They are not squeezed: pictures already are.
const TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xedb88320 : n >>> 1; return n >>> 0; });
export function crc32(bytes) {
  let crc = -1;
  for (const b of bytes) crc = crc >>> 8 ^ TABLE[(crc ^ b) & 255];
  return (crc ^ -1) >>> 0;
}

const record = (...fields) => {
  const view = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0)));
  let at = 0;
  for (const [size, value] of fields) { if (size === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true); at += size; }
  return new Uint8Array(view.buffer);
};

/** files: [[name, bytes]] */
export function zipOf(files) {
  const all = [], list = [];
  let at = 0;
  for (const [name, bytes] of files) {
    const called = new TextEncoder().encode(name), about = [[2, 20], [2, 0x800], [2, 0], [4, 0x210000], [4, crc32(bytes)], [4, bytes.length], [4, bytes.length], [2, called.length], [2, 0]];
    all.push(record([4, 0x04034b50], ...about), called, bytes);
    list.push(record([4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), called);
    at += 30 + called.length + bytes.length;
  }
  const size = list.reduce((n, x) => n + x.length, 0);
  return new Blob([...all, ...list, record([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0])], { type: 'application/zip' });
}
