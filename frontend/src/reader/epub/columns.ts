import type { Columns } from "../../contracts";

/** In "auto", two columns only when each still has this part of the chosen width. */
const AUTO_SHARE = 0.75;
/** Between two columns, as foliate takes it: a part of the width of the page. */
const GAP_PERCENT = 4;

/** As tall as the bar at the top of the reader, the taller one. */
const BAR_HEIGHT = 56;

/** The margin above and below the text when the bars show over it. foliate takes one for both. */
export const clearOfBars = (margin: number) => Math.max(margin, BAR_HEIGHT);

export interface ColumnLayout {
  count: 1 | 2;
  /** foliate's `max-inline-size`, in CSS pixels: the widest a column may be. */
  inlineSize: number;
  /** foliate's `gap`. */
  gap: string;
  /** How wide the text is on screen, both columns and the gap between them. */
  textWidth: number;
}

/** The columns for a book view `width` pixels wide, each at most `columnWidth`. */
export function columnLayout(columns: Columns, columnWidth: number, width: number): ColumnLayout {
  const two = columns === "two" || (columns === "auto" && width >= 2 * AUTO_SHARE * columnWidth);
  if (!two) return { count: 1, inlineSize: columnWidth, gap: "0%", textWidth: Math.min(columnWidth, width) };
  // foliate makes two columns only when the page is wider than one: below that, narrower ones.
  const inlineSize = Math.max(1, Math.min(columnWidth, Math.floor(width / 2)));
  const gap = (GAP_PERCENT / 100) * width;
  return { count: 2, inlineSize, gap: `${GAP_PERCENT}%`, textWidth: Math.min(width - gap, 2 * inlineSize - gap) };
}
