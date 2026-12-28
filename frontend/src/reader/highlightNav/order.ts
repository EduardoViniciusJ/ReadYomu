// Which highlights `]` and `[` go through, and in what order.
import type { BookLocator, Highlight, HighlightColor } from "../../contracts";
import type { BookLocation } from "../types";

const compare = (a: BookLocator, b: BookLocator) => a.segment - b.segment || a.offset - b.offset;

/** The highlights one can jump to, of one color or of all, in the order of the book. */
export function navigable(highlights: Highlight[], color: HighlightColor | null): Highlight[] {
  return highlights
    .filter((highlight) => !highlight.orphan && (color === null || highlight.color === color))
    .sort((a, b) => compare(a, b) || a.createdAt - b.createdAt);
}

/** Whether the highlight starts in what is on screen. */
export function onScreen(highlight: BookLocator, { start, end }: BookLocation["visible"]): boolean {
  return compare(highlight, start) >= 0 && compare(highlight, end) <= 0;
}

/**
 * The next (`1`) or previous (`-1`) one: from `currentId` when it is in the list, otherwise
 * from the place `from`. It goes round at both ends.
 */
export function neighbor(list: Highlight[], currentId: string | null, from: BookLocator, direction: 1 | -1): Highlight | null {
  const current = list.findIndex(({ id }) => id === currentId);
  if (current >= 0) return list.at((current + direction) % list.length) ?? null;
  if (direction === 1) return list.find((highlight) => compare(highlight, from) >= 0) ?? list[0] ?? null;
  return [...list].reverse().find((highlight) => compare(highlight, from) < 0) ?? list.at(-1) ?? null;
}

/** "Highlight `at` of `total`"; `at` counts from 1 and is null without a current one. */
export function counter(list: Highlight[], currentId: string | null): { at: number | null; total: number } {
  const current = list.findIndex(({ id }) => id === currentId);
  return { at: current < 0 ? null : current + 1, total: list.length };
}
