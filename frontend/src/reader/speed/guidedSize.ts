import { bookLength } from "../bookScale";

/** 4 rem, the largest the word gets. */
const LARGEST_PX = 64;

/**
 * The word fits the window: `after` is how many letters follow the fixed one. The
 * parts in `vw` already measure the same at any size of the interface.
 */
export function guidedSize(after: number, percent: number): string {
  const largest = Math.round(bookLength(LARGEST_PX, percent) * 100) / 100;
  return `min(${largest}px, 7vw, ${Math.floor(75 / Math.max(after, 1))}vw)`;
}
