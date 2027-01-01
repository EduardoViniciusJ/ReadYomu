// The places of highlights in a PDF: units of the text of each page, and the painted
// rectangles as fractions of the page, so that no zoom changes them.
import type { HighlightPlace, PagePart, PageRect } from "../../contracts";
import { contextOf, findAgain, readable, sameText, type Span, spanOf, textRects } from "../annotations/quote";
import { rangeAt } from "../textMatch";
import { pageIndex, sheetOf, uprightRect } from "./sheets";

/** The same limit as Rust's. */
export const MAX_PAGES = 20;

/**
 * The place of a selection over the text layers of the pages, given in order. Null when
 * no text is in it. Pages with no text in the selection, such as a picture, are left out.
 * The halves of a page have a copy of its text each: from one to the other is one part.
 */
export function placeOf(layers: HTMLElement[], range: Range): HighlightPlace | null {
  const parts: PagePart[] = [];
  const quotes: string[] = [];
  let prefix = "";
  let suffix = "";
  for (const { page, layer, span } of spansOf(layers, range)) {
    const exact = rangeAt(layer, span.start, span.end);
    const sheet = sheetOf(layer);
    const rects = linesOf(textRects(exact), sheet.box).map((rect) => uprightRect(sheet, rect));
    if (rects.length === 0) continue;
    const context = contextOf(layer.textContent ?? "", span);
    if (parts.length === 0) prefix = context.prefix;
    suffix = context.suffix;
    parts.push({ page, ...span, rects });
    // The lines of a page are not paragraphs.
    quotes.push(readable(exact, " "));
  }
  const [first] = parts;
  if (!first) return null;
  const offset = Math.round((first.rects[0]?.y ?? 0) * 1000);
  return { segment: first.page, offset, anchor: { parts }, quote: quotes.join(" "), prefix, suffix };
}

/** What is selected of each page. */
function spansOf(layers: HTMLElement[], range: Range): { page: number; layer: HTMLElement; span: Span }[] {
  const found: { page: number; layer: HTMLElement; span: Span }[] = [];
  for (const layer of layers) {
    const box = layer.closest("[data-page]");
    const span = spanOf(layer, within(layer, range));
    if (!box || !span) continue;
    const page = pageIndex(box);
    const other = found.at(-1);
    // It leaves one copy of the text at its end and comes into the other at its start.
    if (other?.page === page) other.span = { start: other.span.start, end: span.end };
    else found.push({ page, layer, span });
  }
  // The text of the second half may come first in the file.
  return found.map(({ span: { start, end }, ...rest }) => ({ ...rest, span: { start: Math.min(start, end), end: Math.max(start, end) } }));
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
  // Text on its side has its lines from top to bottom.
  const taller = boxes.reduce((sum, { left, top, right, bottom }) => sum + (bottom - top) - (right - left), 0);
  if (boxes.length < 2 || taller <= 0) return rowsOf(boxes, page);
  return rowsOf(boxes.map(onItsSide), onItsSide(page)).map(({ x, y, w, h }) => ({ x: y, y: x, w: h, h: w }));
}

const onItsSide = ({ left, top, right, bottom, width, height }: DOMRect) => ({ left: top, top: left, right: bottom, bottom: right, width: height, height: width }) as DOMRect;

function rowsOf(boxes: DOMRect[], page: DOMRect): PageRect[] {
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
  const moved = found && placeOf([layer], found);
  if (!moved || !layer.hasAttribute("data-ocr")) return moved;
  // Read again, a scanned page may have other letters there and the same ones elsewhere.
  const [now] = "parts" in moved.anchor ? moved.anchor.parts : [];
  if (!now || !isSamePlace(part.rects, now.rects)) return null;
  return { ...place, anchor: { parts: [{ ...part, start: now.start, end: now.end }] } };
}

/** Each line of one is over a line of the other. */
function isSamePlace(before: PageRect[], after: PageRect[]): boolean {
  const isOver = (one: PageRect, other: PageRect) => {
    const [x, y] = [one.x + one.w / 2, one.y + one.h / 2];
    return x >= other.x && x <= other.x + other.w && y >= other.y && y <= other.y + other.h;
  };
  return before.length === after.length && before.every((rect, at) => isOver(rect, after[at] as PageRect) && isOver(after[at] as PageRect, rect));
}
