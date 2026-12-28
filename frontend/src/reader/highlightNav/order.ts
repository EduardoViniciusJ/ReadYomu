// Which highlights `]` and `[` go through, and in what order.
import type { BookLocator, Highlight, HighlightColor } from "../../contracts";
import { placeOf } from "../annotations/NotesPanel";
import type { BookLocation } from "../types";

type Order = BookLocation["visible"]["order"];

const compare = (a: BookLocator, b: BookLocator) => a.segment - b.segment || a.offset - b.offset;
/** By the order of the view, when it has one of its own: a PDF with its pages split or turned. */
const by = (order: Order) => (a: BookLocator, b: BookLocator) => (order ? order(a) - order(b) : 0) || compare(a, b);
/** With how far across the page of a PDF it is. */
const startOf = (highlight: Highlight): BookLocator => placeOf(highlight) ?? highlight;

/** The highlights one can jump to, of one color or of all, in the order of the book. */
export function navigable(highlights: Highlight[], color: HighlightColor | null, order?: Order): Highlight[] {
  return highlights
    .filter((highlight) => !highlight.orphan && (color === null || highlight.color === color))
    .sort((a, b) => by(order)(startOf(a), startOf(b)) || a.createdAt - b.createdAt);
}

/** Whether the highlight starts in what is on screen. */
export function onScreen(highlight: BookLocator, { start, end, has }: BookLocation["visible"]): boolean {
  if (has) return has(highlight);
  return compare(highlight, start) >= 0 && compare(highlight, end) <= 0;
}

/**
 * The next (`1`) or previous (`-1`) one: from `currentId` when it is in the list, otherwise
 * from the place `from`. It goes round at both ends.
 */
export function neighbor(list: Highlight[], currentId: string | null, from: BookLocator, direction: 1 | -1, order?: Order): Highlight | null {
  const current = list.findIndex(({ id }) => id === currentId);
  if (current >= 0) return list.at((current + direction) % list.length) ?? null;
  const after = (highlight: Highlight) => by(order)(startOf(highlight), from);
  if (direction === 1) return list.find((highlight) => after(highlight) >= 0) ?? list[0] ?? null;
  return [...list].reverse().find((highlight) => after(highlight) < 0) ?? list.at(-1) ?? null;
}

/** "Highlight `at` of `total`"; `at` counts from 1 and is null without a current one. */
export function counter(list: Highlight[], currentId: string | null): { at: number | null; total: number } {
  const current = list.findIndex(({ id }) => id === currentId);
  return { at: current < 0 ? null : current + 1, total: list.length };
}
