/** The side panel is 360 px wide until the user drags its edge. */
export const DEFAULT_PANEL_WIDTH = 360;
/** Rust refuses anything outside 280 to 2000. */
export const MIN_PANEL_WIDTH = 280;
/** What an arrow key moves the edge. */
export const PANEL_STEP = 20;

const MAX_SHARE = 0.6;
/** The book keeps at least this much. */
const MIN_BOOK_WIDTH = 400;

/** The widest the panel gets in a window of this width. It never drops below the least. */
export function maxPanelWidth(windowWidth: number): number {
  const most = Math.min(Math.floor(windowWidth * MAX_SHARE), windowWidth - MIN_BOOK_WIDTH);
  return Math.max(MIN_PANEL_WIDTH, most);
}

export function clampPanelWidth(width: number, windowWidth: number): number {
  return Math.min(maxPanelWidth(windowWidth), Math.max(MIN_PANEL_WIDTH, Math.round(width)));
}

/** The width after a key on the edge, or `null` if the key is not for it. The edge is on the left: arrow left widens. */
export function widthAfterKey(key: string, width: number, windowWidth: number): number | null {
  const wanted: Record<string, number> = {
    ArrowLeft: width + PANEL_STEP,
    ArrowRight: width - PANEL_STEP,
    Home: MIN_PANEL_WIDTH,
    End: maxPanelWidth(windowWidth),
  };
  const next = wanted[key];
  return next === undefined ? null : clampPanelWidth(next, windowWidth);
}
