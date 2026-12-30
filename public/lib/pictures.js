// Makes a picture small enough to keep, on this device. The original stays where it is.
const PIXELS = 1.9e6, LONGEST = 4000; // enough to read the words in a screenshot
const ENOUGH = 330000, SMALL = 480; // bytes for the full one, and how wide the one in the lists is

const EMPTY = 'This picture could not be opened. Save it as JPG or PNG and try again.';
/** Names a camera or phone makes up say nothing about the picture. */
const MADE_UP = /^(?:img|image|screenshot|screen ?shot|photo|picture|pxl|dsc|whatsapp image|signal|capture|received|download|fb img|inshot|snapchat|untitled)\b|^[\d\s()-]+$/i;
export const nameOfPicture = (name) => (MADE_UP.test(name.replace(/[_-]+/g, ' ')) ? '' : name);

/** { width, height, small, full }: two versions of it in base64. */
export async function readPicture(file) {
  const picture = await createImageBitmap(file).catch(() => { throw new Error(EMPTY); }), { width, height } = picture;
  try {
    const scale = Math.min(1, Math.sqrt(PIXELS / (width * height)), LONGEST / Math.max(width, height));
    let size, full;
    for (const [quality, less] of [[.82, 1], [.65, 1], [.6, .75], [.5, .55]]) {
      size = [Math.max(1, Math.round(width * scale * less)), Math.max(1, Math.round(height * scale * less))];
      full = await draw(picture, height, size, quality);
      if (full.size <= ENOUGH) break;
    }
    return { width: size[0], height: size[1], full: await inBase64(full), small: await smallOf(picture) };
  } finally { picture.close(); }
}

/** The one for the lists, which shows the top of a tall one. */
async function smallOf(picture) {
  const { width, height } = picture, wide = Math.min(SMALL, width), part = Math.min(height, width * 1.4);
  return inBase64(await draw(picture, part, [wide, Math.max(1, Math.round(wide * part / width))], .72));
}

/** The same for a picture from a downloaded copy, which is small enough already and stays exactly as it is. */
export async function keptPicture(file) {
  const picture = await createImageBitmap(file).catch(() => { throw new Error('A picture in this copy is damaged.'); });
  try { return { full: await inBase64(file), small: await smallOf(picture) }; } finally { picture.close(); }
}

/** The top `part` of the picture, drawn at another size. */
async function draw(picture, part, [width, height], quality) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height }), pen = canvas.getContext('2d');
  pen.fillStyle = '#fff'; pen.fillRect(0, 0, width, height); // behind what is see-through
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(picture, 0, 0, picture.width, part, 0, 0, width, height);
  const as = (type) => new Promise((done) => canvas.toBlob(done, type, quality));
  let made = await as('image/webp');
  if (made?.type !== 'image/webp') made = await as('image/jpeg'); // Safari cannot make the other
  if (!made) throw new Error(EMPTY);
  return made;
}

const inBase64 = (blob) => new Promise((done, failed) => {
  const reader = new FileReader();
  reader.onload = () => done(reader.result.slice(reader.result.indexOf(',') + 1)); reader.onerror = () => failed(new Error(EMPTY));
  reader.readAsDataURL(blob);
});

export const asUrl = (data) => `data:image/${data.startsWith('/9j/') ? 'jpeg' : 'webp'};base64,${data}`;
