import type { ReadingSettings } from "../contracts";

// The size of the interface zooms the whole window. What belongs to the book is
// divided by the same factor here, only to be drawn: the saved value never changes.
// Sizes fixed in px in the book's own CSS are out of reach and grow with the window.

/** A length over the book, such as the height of the ruler. */
export function bookLength(px: number, percent: number): number {
  return (px * 100) / percent;
}

/** The reading settings as the book must be drawn at this size of the interface. */
export function bookScale(settings: ReadingSettings, percent: number): ReadingSettings {
  return {
    ...settings,
    fontSize: bookLength(settings.fontSize, percent),
    columnWidth: bookLength(settings.columnWidth, percent),
    pageMargin: bookLength(settings.pageMargin, percent),
    pdfZoom: bookLength(settings.pdfZoom, percent),
  };
}

/** The PDF zoom to save for a scale measured on the screen. */
export function savedZoom(drawnScale: number, percent: number): number {
  return Math.round(drawnScale * percent);
}
