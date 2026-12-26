/** The least the board and the book keep, side by side. */
export const MIN_BOARD = 320;
export const MIN_BOOK = 400;
const STEP = 20;

/** The board takes this much of the space it shares with the book; `null` is half. */
export function boardWidth(wanted: number | null, space: number): number {
  return Math.max(MIN_BOARD, Math.min(space - MIN_BOOK, Math.round(wanted ?? space / 2)));
}

/** The width after a key on the edge, or null if the key is not for it. The edge is on the left: arrow left widens. */
export function boardWidthAfterKey(key: string, width: number, space: number): number | null {
  const wanted: Record<string, number> = { ArrowLeft: width + STEP, ArrowRight: width - STEP, Home: 0, End: space };
  const next = wanted[key];
  return next === undefined ? null : boardWidth(next, space);
}
