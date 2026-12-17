/**
 * Removes metadata from a JPEG or PNG before it is published (PDPL): phone photos carry GPS position,
 * device and owner names in EXIF/XMP/text chunks. Pixel data is copied untouched. Returns null for
 * anything that is not a well-formed JPEG or PNG, so a damaged upload is refused rather than stored.
 */
export function stripImageMetadata(bytes: Buffer): Buffer | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return stripJpeg(bytes);
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return stripPng(bytes);
  return null;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_DROP = new Set(["eXIf", "tEXt", "iTXt", "zTXt", "tIME"]);

/**
 * Application segments are dropped unless they are needed to draw the image (allowlist): APP0 JFIF,
 * APP2 ICC colour profile and APP14 Adobe colour transform. EXIF/XMP (APP1), MPF (APP2) and vendor
 * segments all go.
 */
function keepAppSegment(marker: number, payload: Buffer): boolean {
  const tag = (s: string) => payload.subarray(0, s.length).toString("latin1") === s;
  if (marker === 0xe0) return tag("JFIF\0");
  if (marker === 0xe2) return tag("ICC_PROFILE\0");
  if (marker === 0xee) return tag("Adobe");
  return false;
}

function stripJpeg(b: Buffer): Buffer | null {
  const out: Buffer[] = [b.subarray(0, 2)];
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) return null;
    while (b[i + 1] === 0xff) i++; // fill bytes
    const marker = b[i + 1];
    if (marker === undefined) return null;
    if (marker === 0xd9) {
      // End of image: anything after it (a second image, a motion-photo video, vendor trailers) is dropped.
      out.push(b.subarray(i, i + 2));
      return Buffer.concat(out);
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      out.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > b.length) return null;
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) return null;
    const isApp = marker >= 0xe0 && marker <= 0xef;
    const drop = marker === 0xfe || (isApp && !keepAppSegment(marker, b.subarray(i + 4, i + 2 + len)));
    if (!drop) out.push(b.subarray(i, i + 2 + len));
    i += 2 + len;
    if (marker === 0xda) {
      // Entropy-coded data runs to the next marker; FF00 (stuffed byte) and restart markers belong to it.
      // Segments after it (more scans, tables, or metadata between progressive scans) go round the loop again.
      let j = i;
      while (j < b.length) {
        if (b[j] === 0xff) {
          const n = b[j + 1];
          if (n === undefined) return null;
          if (n !== 0x00 && n !== 0xff && !(n >= 0xd0 && n <= 0xd7)) break;
        }
        j++;
      }
      if (j >= b.length) return null; // the file ends inside the image data
      out.push(b.subarray(i, j));
      i = j;
    }
  }
  return null;
}

function stripPng(b: Buffer): Buffer | null {
  const out: Buffer[] = [PNG_SIGNATURE];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = b.readUInt32BE(i);
    const type = b.subarray(i + 4, i + 8).toString("latin1");
    const end = i + 12 + len;
    if (end > b.length) return null;
    if (!PNG_DROP.has(type)) out.push(b.subarray(i, end));
    i = end;
    if (type === "IEND") return Buffer.concat(out);
  }
  return null;
}
