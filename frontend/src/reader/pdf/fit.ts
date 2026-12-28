// How big the pages of the PDF are in the window, and whether two of them go side by side.
import type { Columns, PdfFit } from "../../contracts";
import { MAX_ZOOM, PAGE_GAP, type PageSize, type RowScale } from "./layout";

export interface PdfShape {
  fit: PdfFit;
  /** 1 is 100%; only for the fit "zoom". */
  zoom: number;
  pages: Columns;
  /** Size of the interface, in percent: it enlarges every px of the window. */
  uiScale?: number;
}

/** What the scroller shows, without its scroll bars. Zero while it is not known. */
export interface Viewport {
  width: number;
  height: number;
}

/** A page smaller than this could not be read anyway. */
const MIN_FIT = 0.1;
/** In "auto", two pages only when they are almost as big as one would be... */
const SPREAD_SHARE = 0.9;
/** ...or, filling the width, when each one is close to its real size. */
const SPREAD_WIDTH_SCALE = 0.9;

function widthScale({ width }: Viewport, slots: number, page: number): number {
  return (width - 2 * PAGE_GAP) / (slots * page);
}

function heightScale({ height }: Viewport, page: number): number {
  return (height - 2 * PAGE_GAP) / page;
}

/** Whether the window has room for two pages like `page` side by side. */
export function isSpread({ fit, zoom, pages, uiScale = 100 }: PdfShape, viewport: Viewport, page: PageSize | undefined): boolean {
  if (pages !== "auto") return pages === "two";
  if (!page || viewport.width === 0) return false;
  const two = widthScale(viewport, 2, page.width);
  if (fit === "zoom") return two >= zoom;
  // "Close to its real size" is what the eye sees, not what the page counts.
  if (fit === "width") return (two * uiScale) / 100 >= SPREAD_WIDTH_SCALE;
  const height = heightScale(viewport, page.height);
  return Math.min(two, height) >= SPREAD_SHARE * Math.min(widthScale(viewport, 1, page.width), height);
}

/** Pages of other sizes fit on their own. A page alone among pairs is as big as one of a pair. */
export function rowScale({ fit, zoom, uiScale = 100 }: PdfShape, viewport: Viewport, spread: boolean): RowScale {
  if (fit === "zoom" || viewport.width === 0) return () => zoom;
  return (row) => {
    const width = widthScale(viewport, spread ? 2 : 1, Math.max(...row.map((page) => page.width)));
    const height = heightScale(viewport, Math.max(...row.map((page) => page.height)));
    return Math.min(Math.max(fit === "width" ? width : Math.min(width, height), MIN_FIT), (MAX_ZOOM * 100) / uiScale);
  };
}
