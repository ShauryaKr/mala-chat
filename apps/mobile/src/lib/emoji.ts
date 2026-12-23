// A message made only of emoji is shown bigger: one emoji alone on the page with no bubble, several in a snug bubble.

const PICTURE = /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{25A0}-\u{25FF}\u{2600}-\u{27BF}\u{2900}-\u{297F}\u{2B00}-\u{2BFF}\u00A9\u00AE\u203C\u2049\u2122\u2139\u3030\u303D\u3297\u3299]/u;
const MAX = 30;

const isTone = (c: number) => c >= 0x1f3fb && c <= 0x1f3ff;
const isTag = (c: number) => c >= 0xe0020 && c <= 0xe007f;
const isRegional = (c: number) => c >= 0x1f1e6 && c <= 0x1f1ff;
const isSelector = (c: number) => c === 0xfe0f || c === 0xfe0e;

/** How many emoji the text holds when it holds nothing else (spaces aside). 0 means it is normal text. */
export function emojiOnly(text: string | null | undefined): number {
  if (!text) return 0;
  const chars = Array.from(text.trim());
  if (!chars.length) return 0;
  let count = 0;
  let joinNext = false;
  let openFlag = false;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const code = ch.codePointAt(0)!;
    if (/\s/u.test(ch)) {
      openFlag = false;
      continue;
    }
    if (isSelector(code) || isTone(code) || isTag(code) || code === 0x20e3) {
      if (count === 0) return 0;
      continue;
    }
    if (code === 0x200d) {
      if (count === 0) return 0;
      joinNext = true;
      continue;
    }
    if (isRegional(code)) {
      // Two regional letters make one flag.
      if (openFlag) openFlag = false;
      else {
        count++;
        openFlag = true;
      }
      joinNext = false;
      continue;
    }
    openFlag = false;
    if (/[0-9#*]/.test(ch)) {
      // Only a keycap (1️⃣) counts; a plain digit is text.
      const next = chars[i + 1]?.codePointAt(0);
      const after = chars[i + 2]?.codePointAt(0);
      if (next === 0x20e3 || (next === 0xfe0f && after === 0x20e3)) {
        count++;
        continue;
      }
      return 0;
    }
    if (!PICTURE.test(ch)) return 0;
    if (joinNext) joinNext = false;
    else count++;
  }
  return count > 0 && count <= MAX ? count : 0;
}

/** Font size by how many emoji there are: the fewer, the bigger. */
export function emojiSize(count: number): number {
  if (count <= 1) return 68;
  if (count === 2) return 46;
  if (count === 3) return 40;
  if (count === 4) return 34;
  if (count <= 6) return 30;
  return 26;
}
