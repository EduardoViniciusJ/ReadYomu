import type { FoliateView } from "../../vendor/foliate-js/view.js";

/**
 * The text at the top of the screen while scrolling, or null when it cannot tell. foliate only
 * tells a place some time after the scrolling stops: a link clicked before that would leave
 * from the place before the scrolling.
 */
export function topOfScreen({ renderer, ...view }: Pick<FoliateView, "renderer"> & { top: number }): { index: number; range: Range } | null {
  const { index, doc } = renderer?.getContents()[0] ?? {};
  const page = doc?.defaultView;
  const frame = page?.frameElement;
  if (renderer?.getAttribute("flow") !== "scrolled" || index === undefined || !page || !frame) return null;
  // Vertical text scrolls sideways.
  if (page.getComputedStyle(doc.body).writingMode.startsWith("vertical")) return null;
  const { top, width } = frame.getBoundingClientRect();
  // Above the frame there is nothing: the chapter starts lower than the screen.
  const range = doc.caretRangeFromPoint?.(width / 2, Math.max(view.top - top, 0) + 1);
  return range && doc.body.contains(range.startContainer) ? { index, range } : null;
}
