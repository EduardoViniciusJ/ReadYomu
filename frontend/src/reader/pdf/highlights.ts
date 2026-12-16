// The places of highlights in a PDF: units of the text of each page, and the painted
// rectangles as fractions of the page, so that no zoom changes them.
import type { HighlightPlace, PagePart, PageRect } from "../../contracts";
import { contextOf, findAgain, readable, sameText, spanOf, textRects } from "../annotations/quote";
import { rangeAt } from "../textMatch";

/** The same limit as Rust's. */
export const MAX_PAGES = 20;

export const pageIndex = (page: Element) => Number(page.getAttribute("data-page"));

/**
 * The place of a selection over the text layers of the pages, given in order. Null when
 * no text is in it. Pages with no text in the selection, such as a picture, are left out.
 */
export function placeOf(layers: HTMLElement[], range: Range): HighlightPlace | null {
  const parts: PagePart[] = [];
  const quotes: string[] = [];
  let prefix = "";
  let suffix = "";
  for (const layer of layers) {
    const page = layer.closest("[data-page]");
    const span = spanOf(layer, within(layer, range));
    if (!page || !span) continue;
    const exact = rangeAt(layer, span.start, span.end);
    const rects = linesOf(textRects(exact), page.getBoundingClientRect());
    if (rects.length === 0) continue;
    const context = contextOf(layer.textContent ?? "", span);
    if (parts.length === 0) prefix = context.prefix;
    suffix = context.suffix;
    parts.push({ page: pageIndex(page), ...span, rects });
    // The lines of a page are not paragraphs.
    quotes.push(readable(exact, " "));
  }
  const [first] = parts;
  if (!first) return null;
  const offset = Math.round((first.rects[0]?.y ?? 0) * 1000);
  return { segment: first.page, offset, anchor: { parts }, quote: quotes.join(" "), prefix, suffix };
}

/** The part of a range inside `root`; it must touch it. */
function within(root: Node, range: Range): Range {
  const part = range.cloneRange();
  if (!root.contains(range.startContainer)) part.setStart(root, 0);
  if (!root.contains(range.endContainer)) part.setEnd(root, root.childNodes.length);
  return part;
}

/** pdf.js gives a box per run of text: those of one line become one, as fractions of the page. */
export function linesOf(boxes: DOMRect[], page: DOMRect): PageRect[] {
  const lines: { left: number; top: number; right: number; bottom: number }[] = [];
  for (const { left, top, right, bottom } of boxes) {
    const line = lines.at(-1);
    const height = bottom - top;
    const shared = line ? Math.min(line.bottom, bottom) - Math.max(line.top, top) : 0;
    // Farther than a letter or two, it is another column.
    const isNear = line && left <= line.right + height * 1.5 && right >= line.left - height * 1.5;
    if (line && isNear && shared > Math.min(line.bottom - line.top, height) / 2) {
      line.left = Math.min(line.left, left);
      line.top = Math.min(line.top, top);
      line.right = Math.max(line.right, right);
      line.bottom = Math.max(line.bottom, bottom);
    } else lines.push({ left, top, right, bottom });
  }
  return lines.flatMap((line) => {
    const x = fraction(line.left - page.left, page.width);
    const y = fraction(line.top - page.top, page.height);
    const w = round(fraction(line.right - page.left, page.width) - x);
    const h = round(fraction(line.bottom - page.top, page.height) - y);
    return w > 0 && h > 0 ? [{ x, y, w, h }] : [];
  });
}

const round = (value: number) => Math.round(value * 1e5) / 1e5;
const fraction = (part: number, whole: number) => round(Math.min(Math.max(part / whole, 0), 1));

/**
 * The new place of a highlight when the text of its page is not where it was. Null when it
 * is, when it is not there at all, or when it goes through several pages: what is painted
 * comes from the rectangles, which hold because the file never changes.
 */
export function movedIn(layer: HTMLElement, place: HighlightPlace): HighlightPlace | null {
  const { anchor, quote } = place;
  const part = "parts" in anchor && anchor.parts.length === 1 ? anchor.parts[0] : undefined;
  if (!part || sameText((layer.textContent ?? "").slice(part.start, part.end), quote)) return null;
  const found = findAgain(layer, place, part.start);
  return found && placeOf([layer], found);
}
