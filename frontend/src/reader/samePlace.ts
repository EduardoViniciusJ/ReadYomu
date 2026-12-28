import type { HighlightPlace } from "../contracts";

/**
 * Tells one selection from another, however large the page is drawn. In a PDF the text counts, not
 * its rectangles: they change a little with the size, and a line has the same word twice.
 */
export function placeKey({ segment, offset, quote, anchor }: HighlightPlace): string {
  if (!("parts" in anchor)) return [segment, offset, quote].join(" ");
  return anchor.parts.map(({ page, start, end }) => `${page}:${start}-${end}`).join(" ");
}
