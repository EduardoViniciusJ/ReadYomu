// Where a place of the book is in the progress bar, from 0 to 1.
import type { BookLocator } from "../../contracts";

/** A PDF: the same sum the footer makes while reading. Null before the pages are known. */
export function pdfProgress({ segment, offset }: BookLocator, pageCount: number): number | null {
  return pageCount ? Math.min((segment + offset / 1000) / pageCount, 1) : null;
}

/**
 * EPUB and TXT: inside section `index`, which goes from `fractions[index]` to the next one,
 * `offset` of `length` units of text. Null when the section has no place in the bar.
 */
export function sectionProgress(fractions: number[], index: number, offset: number, length: number): number | null {
  const [start, end] = [fractions[index], fractions[index + 1]];
  if (start === undefined || end === undefined) return null;
  return start + (length > 0 ? Math.min(offset / length, 1) : 0) * (end - start);
}
