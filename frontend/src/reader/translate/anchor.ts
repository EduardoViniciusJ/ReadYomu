/** Less than this beside the text is no place for the balloon: its margins, its controls and a few lines. */
const ROOM = 200;

/** The smallest box with all of these. */
export function boxAround(rects: DOMRect[]): DOMRect {
  const left = Math.min(...rects.map((rect) => rect.left));
  const top = Math.min(...rects.map((rect) => rect.top));
  const right = Math.max(...rects.map((rect) => rect.left + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.top + rect.height));
  return new DOMRect(left, top, right - left, bottom - top);
}

/**
 * What the balloon of a selection keeps clear of: the text and its menu. With no room beside
 * them, only the menu or, without it, the `end` of the text. `height` is of the window.
 */
export function clearOf(text: DOMRect, menu: DOMRect | null, height: number, end = text): DOMRect {
  // Until it has a place, the menu waits out of the window.
  const placed = menu && menu.top + menu.height > 0 ? menu : null;
  const both = placed ? boxAround([text, placed]) : text;
  const room = Math.max(both.top, height - both.top - both.height);
  return room < ROOM ? (placed ?? end) : both;
}
