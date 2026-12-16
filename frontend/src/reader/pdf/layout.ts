// Where each page of the PDF sits in the scrolling column. Pure, so it is easy to test.
import type { ArrivedBy } from "../../contracts";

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

/** What is on screen, and whether the user scrolled there or asked to go there. */
export interface PdfStep {
  start: PdfPosition;
  end: PdfPosition;
  arrivedBy: ArrivedBy;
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

const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
export const MIN_ZOOM = ZOOM_STEPS[0] ?? 0.5;
export const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1] ?? 4;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export function buildLayout(sizes: PageSize[], scale: number): PdfLayout {
  const tops: number[] = [];
  const heights: number[] = [];
  let next = PAGE_GAP;
  let width = 0;
  for (const size of sizes) {
    const height = size.height * scale;
    tops.push(next);
    heights.push(height);
    next += height + PAGE_GAP;
    width = Math.max(width, size.width * scale);
  }
  return { tops, heights, total: next, width };
}

/** The page whose slot (the gap above it plus the page) holds `y`. */
function pageAt(layout: PdfLayout, y: number): number {
  let low = 0;
  let high = layout.tops.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((layout.tops[middle] ?? 0) - PAGE_GAP <= y) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** First and last page to draw; `last < first` when there is nothing. */
export function visiblePages(layout: PdfLayout, scrollTop: number, viewport: number, overscan: number) {
  const count = layout.tops.length;
  if (count === 0) return { first: 0, last: -1 };
  const first = pageAt(layout, scrollTop) - overscan;
  const last = pageAt(layout, scrollTop + Math.max(viewport - 1, 0)) + overscan;
  return { first: Math.max(first, 0), last: Math.min(last, count - 1) };
}

export function positionAt(layout: PdfLayout, scrollTop: number): PdfPosition {
  if (layout.tops.length === 0) return { page: 0, offset: 0 };
  // The browser rounds the scroll, so the top of a page may be a fraction of a pixel away.
  const page = pageAt(layout, scrollTop + 1);
  const top = layout.tops[page] ?? 0;
  const height = layout.heights[page] || 1;
  return { page, offset: Math.round(clamp((scrollTop - top) / height, 0, 1) * 1000) };
}

export function scrollTopFor(layout: PdfLayout, position: PdfPosition): number {
  const count = layout.tops.length;
  if (count === 0) return 0;
  const page = clamp(Math.floor(position.page), 0, count - 1);
  const offset = clamp(position.offset, 0, 1000);
  const top = layout.tops[page] ?? 0;
  // The very top of a page shows the gap above it too.
  if (offset === 0) return top - PAGE_GAP;
  return top + ((layout.heights[page] ?? 0) * offset) / 1000;
}

/** The zoom step after (`1`) or before (`-1`) `scale`, stopping at the ends. */
export function nextZoom(scale: number, direction: 1 | -1): number {
  const steps = direction === 1 ? ZOOM_STEPS : [...ZOOM_STEPS].reverse();
  const found = steps.find((step) => (direction === 1 ? step > scale + 1e-9 : step < scale - 1e-9));
  return found ?? (direction === 1 ? MAX_ZOOM : MIN_ZOOM);
}
