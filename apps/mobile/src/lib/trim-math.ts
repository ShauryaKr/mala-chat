/** Small sums behind the video trim strip. Times are in milliseconds. */

export type Range = { start: number; end: number };

export const MIN_SPAN = 1000;

/** Moves the left handle to `to`, keeping the clip between 1 second and `maxSpan` long. */
export function moveStart(range: Range, to: number, total: number, maxSpan: number): Range {
  const low = Math.max(0, range.end - maxSpan);
  const high = Math.max(low, Math.min(range.end - MIN_SPAN, total));
  return { start: Math.min(Math.max(to, low), high), end: range.end };
}

/** Moves the right handle to `to`, keeping the clip between 1 second and `maxSpan` long. */
export function moveEnd(range: Range, to: number, total: number, maxSpan: number): Range {
  const low = Math.min(range.start + MIN_SPAN, total);
  const high = Math.max(low, Math.min(total, range.start + maxSpan));
  return { start: range.start, end: Math.min(Math.max(to, low), high) };
}

/** What is chosen when the video is first shown: from the start, up to `maxSpan`. */
export function firstRange(total: number, maxSpan: number): Range {
  return { start: 0, end: total > 0 ? Math.min(total, maxSpan) : maxSpan };
}

/** True when the chosen range is shorter than the whole video. */
export function isCut(range: Range, total: number): boolean {
  return range.start > 250 || (total > 0 && range.end < total - 250);
}

/** A rough size for what will be sent: the original scaled to the chosen length, but standard quality is capped at about 2 Mbps. */
export function estimateBytes(size: number, range: Range, total: number, hd: boolean): number {
  const span = Math.max(range.end - range.start, 0);
  const share = total > 0 ? Math.min(span / total, 1) : 1;
  const scaled = size * share;
  if (hd) return scaled;
  const cap = (span / 1000) * 270 * 1024;
  return Math.min(scaled, cap);
}

export const clock = (ms: number) => {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
