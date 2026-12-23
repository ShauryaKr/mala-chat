// Where the floating chat bubbles sit. Plain sums, no drawing, so they are easy to test.

export const BUBBLE = 62;
/** Closer than this and bubbles become one pile; otherwise they keep this much distance so they never half cover each other. */
const PILE = 34;
const APART = BUBBLE + 6;

export type Spot = { id: string; right: boolean; y: number };
export type Area = { left: number; right: number; top: number; bottom: number };

/** `y` is kept as a share (0 to 1) of the height, so a place still makes sense after turning the phone or resizing. */
export const toPx = (y: number, area: Area) => area.top + Math.min(1, Math.max(0, y)) * Math.max(0, area.bottom - area.top - BUBBLE);
export const toShare = (px: number, area: Area) => Math.min(1, Math.max(0, (px - area.top) / Math.max(1, area.bottom - area.top - BUBBLE)));

/** The place for a bubble (or pile) let go at `px` on one side: onto a pile, or neatly beside its neighbours. */
export function settle(px: number, right: boolean, others: Spot[], area: Area): number {
  const lowest = Math.max(area.top, area.bottom - BUBBLE);
  const taken = others.filter((o) => o.right === right).map((o) => toPx(o.y, area));
  let y = Math.min(lowest, Math.max(area.top, px));
  const pile = taken.filter((t) => Math.abs(t - y) < PILE).sort((a, b) => Math.abs(a - y) - Math.abs(b - y))[0];
  if (pile !== undefined) return pile;
  const near = taken.filter((t) => Math.abs(t - y) < APART).sort((a, b) => Math.abs(a - y) - Math.abs(b - y))[0];
  if (near === undefined) return y;
  const moved = near + (y >= near ? APART : -APART);
  y = Math.min(lowest, Math.max(area.top, moved));
  // No room beside it: join the closest one instead.
  const clash = taken.filter((t) => Math.abs(t - y) < APART - 1).sort((a, b) => Math.abs(a - y) - Math.abs(b - y))[0];
  return clash === undefined ? y : clash;
}

/** A free place on the right edge for a new bubble, from `start` (a share of the height) downwards, then upwards. */
export function freePlace(others: Spot[], area: Area, start: number): number {
  const taken = others.filter((o) => o.right).map((o) => toPx(o.y, area));
  const first = toPx(start, area);
  for (let step = 0; step < 14; step++) {
    for (const y of [first + step * APART, first - step * APART]) {
      if (y >= area.top - 0.5 && y <= area.bottom - BUBBLE + 0.5 && taken.every((t) => Math.abs(t - y) >= APART - 1)) return toShare(y, area);
    }
  }
  return start;
}

/** Bubbles that share a place form a pile. The order inside a pile is the order they came in. */
export function piles(spots: Spot[], area: Area): Spot[][] {
  const out: Spot[][] = [];
  for (const spot of spots) {
    const home = out.find((p) => p[0].right === spot.right && Math.abs(toPx(p[0].y, area) - toPx(spot.y, area)) < 5);
    if (home) home.push(spot);
    else out.push([spot]);
  }
  return out;
}

/** The heights for a pile that is spread out around where it stands, kept inside the screen. */
export function spread(px: number, count: number, area: Area): number[] {
  const tall = (count - 1) * APART + BUBBLE;
  const top = Math.max(area.top, Math.min(area.bottom - tall, px - ((count - 1) * APART) / 2));
  return Array.from({ length: count }, (_, i) => top + i * APART);
}
