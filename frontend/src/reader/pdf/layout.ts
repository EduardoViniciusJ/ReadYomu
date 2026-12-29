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
  /** How far across, from 0 to 1000, when the page is split or turned; it tells the halves apart. */
  x?: number;
  /** Where a link points: `x` only tells the half, and the top is the top in any turn. */
  isTarget?: boolean;
}

/** What is on screen, and whether the user scrolled there or asked to go there. */
export interface PdfStep {
  start: PdfPosition;
  end: PdfPosition;
  arrivedBy: ArrivedBy;
  /** With pages split or turned, their places alone do not tell these three. */
  progress?: number;
  has?: (place: PdfPosition) => boolean;
  /** Goes up in the order of reading; another function when that order changes. */
  order?: (place: PdfPosition) => number;
}

/** The pages side by side: one, or two like an open book. */
export interface PdfRow {
  first: number;
  last: number;
  top: number;
  /** Of the tallest one. */
  height: number;
  width: number;
}

export interface PdfLayout {
  rows: PdfRow[];
  /** Of each page, in pixels from the corner of the column. */
  tops: number[];
  lefts: number[];
  widths: number[];
  heights: number[];
  scales: number[];
  /** Height of the whole column. */
  total: number;
  /** Width of the widest row. */
  width: number;
}

/** Space between the rows of pages, and around them. Two pages side by side touch. */
export const PAGE_GAP = 12;

const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
export const MIN_ZOOM = ZOOM_STEPS[0] ?? 0.5;
export const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1] ?? 4;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** How big the pages of a row are; each row may fit the window on its own. */
export type RowScale = (row: PageSize[]) => number;

/**
 * `spread` puts two pages side by side. The first one stays alone, as the cover of a
 * book, so the even pages are on the left, as in print.
 */
export function buildLayout(sizes: PageSize[], scaleOf: RowScale | number, spread = false): PdfLayout {
  const layout: PdfLayout = { rows: [], tops: [], lefts: [], widths: [], heights: [], scales: [], total: PAGE_GAP, width: 0 };
  for (let first = 0; first < sizes.length; ) {
    const last = spread && first > 0 ? Math.min(first + 1, sizes.length - 1) : first;
    const row = sizes.slice(first, last + 1);
    const scale = typeof scaleOf === "number" ? scaleOf : scaleOf(row);
    let [width, height] = [0, 0];
    for (const size of row) {
      layout.tops.push(layout.total);
      layout.widths.push(size.width * scale);
      layout.heights.push(size.height * scale);
      layout.scales.push(scale);
      width = Math.max(width, size.width * scale);
      height = Math.max(height, size.height * scale);
    }
    if (row.length === 2) width *= 2;
    layout.rows.push({ first, last, top: layout.total, height, width });
    layout.total += height + PAGE_GAP;
    layout.width = Math.max(layout.width, width);
    first = last + 1;
  }
  layout.lefts = leftsOf(layout);
  return layout;
}

/** One page is centred; two touch at the middle, like an open book, whatever their sizes. */
function leftsOf({ rows, widths, width }: Pick<PdfLayout, "rows" | "widths" | "width">): number[] {
  const middle = width / 2;
  const lefts: number[] = [];
  for (const { first, last } of rows) {
    const pageWidth = widths[first] ?? 0;
    lefts[first] = first === last ? middle - pageWidth / 2 : middle - pageWidth;
    if (last > first) lefts[last] = middle;
  }
  return lefts;
}

/** The same layout with nothing but the row of `page`, for turning pages instead of scrolling. */
export function onlyRow(layout: PdfLayout, page: number): PdfLayout {
  const found = layout.rows[rowOf(layout, page)];
  if (!found) return layout;
  const row = { ...found, top: PAGE_GAP };
  const tops: number[] = [];
  for (let index = row.first; index <= row.last; index++) tops[index] = PAGE_GAP;
  const alone = { ...layout, rows: [row], tops, total: row.height + 2 * PAGE_GAP, width: row.width };
  return { ...alone, lefts: leftsOf(alone) };
}

/** The last row for which `starts` is true, or the first one. */
function lastRow({ rows }: PdfLayout, starts: (row: PdfRow) => boolean): number {
  let low = 0;
  let high = rows.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (starts(rows[middle] as PdfRow)) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The row that has the page. */
export const rowOf = (layout: PdfLayout, page: number) => lastRow(layout, ({ first }) => first <= page);

/** The row whose slot (the gap above it plus the pages) holds `y`. */
const rowAt = (layout: PdfLayout, y: number) => lastRow(layout, ({ top }) => top - PAGE_GAP <= y);

/** First and last page to draw, `overscan` rows past the screen; `last < first` when there is nothing. */
export function visiblePages(layout: PdfLayout, scrollTop: number, viewport: number, overscan: number) {
  const { rows } = layout;
  const first = rows[Math.max(rowAt(layout, scrollTop) - overscan, 0)];
  const last = rows[Math.min(rowAt(layout, scrollTop + Math.max(viewport - 1, 0)) + overscan, rows.length - 1)];
  return first && last ? { first: first.first, last: last.last } : { first: 0, last: -1 };
}

/** The place at the top of the screen. Of two pages side by side, the left one. */
export function positionAt(layout: PdfLayout, scrollTop: number): PdfPosition {
  // The browser rounds the scroll, so the top of a page may be a fraction of a pixel away.
  const row = layout.rows[rowAt(layout, scrollTop + 1)];
  return row ? { page: row.first, offset: offsetIn(layout, row.first, scrollTop) } : { page: 0, offset: 0 };
}

/**
 * How far the bottom of the screen goes. Two pages side by side are read one after the
 * other: the right one only counts once the whole left one is on screen, or the reader
 * would be marked as past what they have not seen.
 */
export function endAt(layout: PdfLayout, bottom: number): PdfPosition {
  const row = layout.rows[rowAt(layout, bottom + 1)];
  if (!row) return { page: 0, offset: 0 };
  const page = offsetIn(layout, row.first, bottom) === 1000 ? row.last : row.first;
  return { page, offset: offsetIn(layout, page, bottom) };
}

function offsetIn(layout: PdfLayout, page: number, y: number): number {
  return Math.round(clamp((y - (layout.tops[page] ?? 0)) / (layout.heights[page] || 1), 0, 1) * 1000);
}

export function scrollTopFor(layout: PdfLayout, position: PdfPosition): number {
  const [first, last] = [layout.rows[0], layout.rows.at(-1)];
  if (!first || !last) return 0;
  const page = clamp(Math.floor(position.page), first.first, last.last);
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
