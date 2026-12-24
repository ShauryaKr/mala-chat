/**
 * Phones write the place where a video was filmed inside the file. A post can be seen by strangers, so that place is
 * blanked out first. Only those few characters change; the picture and sound stay as they are.
 */
export type Reader = { size: number; read: (offset: number, length: number) => Promise<Uint8Array> };
/** What to write where. */
export type Patch = { offset: number; bytes: Uint8Array };

const PLUS = 43;
const MINUS = 45;
const MOST = 40 * 1024 * 1024;
const digit = (byte: number) => byte >= 48 && byte <= 57;
const number32 = (b: Uint8Array, at: number) => b[at] * 0x1000000 + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3];
const name4 = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/** Finds places inside the part of an MP4 or MOV file that holds its notes ("moov"). */
export async function findPlaces(file: Reader): Promise<Patch[]> {
  const patches: Patch[] = [];
  for (let offset = 0; offset + 8 <= file.size; ) {
    const head = await file.read(offset, 16);
    if (head.length < 8) break;
    let size = number32(head, 0);
    if (size === 1 && head.length >= 16) size = number32(head, 8) * 0x100000000 + number32(head, 12);
    if (size === 0) size = file.size - offset;
    if (size < 8) break;
    const name = name4(head, 4);
    if ((name === 'moov' || name === 'meta' || name === 'udta') && size <= MOST) patches.push(...placesIn(await file.read(offset, size), offset));
    offset += size;
  }
  return patches;
}

function placesIn(bytes: Uint8Array, offset: number): Patch[] {
  const found: Patch[] = [];
  for (let i = 0; i < bytes.length - 12; i++) {
    // Written as text: +25.5941+085.1376+050.000/
    if ((bytes[i] === PLUS || bytes[i] === MINUS) && digit(bytes[i + 1]) && digit(bytes[i + 2])) {
      const text = String.fromCharCode(...bytes.subarray(i, i + 48));
      const place = /^[+-]\d{2,3}(?:\.\d+)?[+-]\d{3}(?:\.\d+)?(?:[+-]\d+(?:\.\d+)?)?(?=\/|CRS)/.exec(text)?.[0];
      if (place) {
        found.push({ offset: offset + i, bytes: Uint8Array.from(place, (c) => (/\d/.test(c) ? 48 : c.charCodeAt(0))) });
        i += place.length;
      }
    } else if (bytes[i] === 108 && i >= 4 && name4(bytes, i) === 'loci') {
      // Written as numbers, in its own small box. Everything after its header is cleared.
      const size = number32(bytes, i - 4);
      const from = i + 10;
      const to = i - 4 + size;
      if (size > 20 && size < 1000 && to <= bytes.length) found.push({ offset: offset + from, bytes: new Uint8Array(to - from) });
    }
  }
  return found;
}
