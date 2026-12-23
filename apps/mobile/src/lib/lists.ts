/** For long lists: draw well ahead of the thumb, so a fast flick doesn't run out of rows and stop. */
export const SMOOTH = { initialNumToRender: 16, maxToRenderPerBatch: 16, updateCellsBatchingPeriod: 16, windowSize: 25 } as const;

/** For setState: keeps the old value when the new one says the same thing, so nothing is redrawn for no reason. */
export const keepSame = <T,>(fresh: T) => (old: T): T => (JSON.stringify(old) === JSON.stringify(fresh) ? old : fresh);
