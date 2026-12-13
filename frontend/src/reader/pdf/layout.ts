// Where each page of the PDF sits in the scrolling column. Pure, so it is easy to test.

/** Page size in CSS pixels at zoom 1. */
export interface PageSize {
  width: number;
  height: number;
}

/**
 * Where the reader is (T08): `page` is the segment, counted from 0, and `offset`
 * is how far down that page, from 0 to 1000, so it does not change with the zoom.
 */
export interface PdfPosition {
  page: number;
  offset: number;
}

export interface PdfLayout {
  /** Top of each page, in pixels from the top of the column. */
  tops: number[];
  heights: number[];
  /** Height of the whole column. */
  total: number;
  /** Width of the widest page. */
  width: number;
}

/** Space between pages, and above the first one. */
export const PAGE_GAP = 12;

export function buildLayout(_sizes: PageSize[], _scale: number): PdfLayout {
  return { tops: [], heights: [], total: 0, width: 0 };
}

export function visiblePages(
  _layout: PdfLayout,
  _scrollTop: number,
  _viewport: number,
  _overscan: number,
): { first: number; last: number } {
  throw new Error("not implemented");
}

export function positionAt(_layout: PdfLayout, _scrollTop: number): PdfPosition {
  throw new Error("not implemented");
}

export function scrollTopFor(_layout: PdfLayout, _position: PdfPosition): number {
  throw new Error("not implemented");
}

export function nextZoom(_scale: number, _direction: 1 | -1): number {
  throw new Error("not implemented");
}
