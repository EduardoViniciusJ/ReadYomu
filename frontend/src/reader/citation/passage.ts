// What a citation needs of a selection, kept after the selection is gone.
import type { BookFormat, BookLocator, PrintedPages } from "../../contracts";
import type { BookSelection } from "../types";

export interface CitedPassage {
  quote: string;
  from: BookLocator;
  to: BookLocator | null;
  printed: PrintedPages | null;
  /** PDF only: the sheets of the file where it starts and ends, from 1. */
  sheets: [number, number] | null;
}

export function passageOf(format: BookFormat, selection: BookSelection): CitedPassage | null {
  const { place, text, end, printed } = selection;
  if (!place || !text) return null;
  const from = { segment: place.segment, offset: place.offset };
  if (format !== "pdf" || !("parts" in place.anchor)) return { quote: text, from, to: end ?? null, printed: null, sheets: null };
  // A sheet the selection only touches, with no character of it, is not where it ends.
  const last = place.anchor.parts.filter((part) => part.end > part.start).at(-1);
  const to = last ? { segment: last.page, offset: last.end } : null;
  return { quote: text, from, to, printed: printed ?? null, sheets: [from.segment + 1, (last?.page ?? from.segment) + 1] };
}
