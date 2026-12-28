// The pages on screen as the browser has them. A box (`data-page`) shows a part of a sheet
// (`data-sheet`), which is the whole page, turned. The halves of a page have a copy of its
// text each, so a place of the text has to be looked for in the half that shows it.
import type { PageRect, PageTurn } from "../../contracts";
import { type Point, turnBack, turnPoint } from "./pieces";

const READY = "[data-text-ready]";

export const pageIndex = (page: Element) => Number(page.getAttribute("data-page"));

/** The text of a page, once for each half on screen. */
export function layersOf(root: Element, page: number): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(`[data-page="${page}"] ${READY}`));
}

interface Sheet {
  /** Of the whole page as it is on screen, also what is hidden. */
  box: DOMRect;
  turn: PageTurn;
}

/** The sheet of an element inside it, or of the box of a page. */
export function sheetOf(element: Element): Sheet {
  const sheet = element.closest<HTMLElement>("[data-sheet]") ?? element.querySelector<HTMLElement>("[data-sheet]");
  const page = sheet ?? element.closest("[data-page]") ?? element;
  return { box: page.getBoundingClientRect(), turn: Number(sheet?.dataset.sheet ?? 0) as PageTurn };
}

/** A point of the window, in fractions of the original page. */
export function pointIn({ box, turn }: Sheet, { x, y }: Point): Point {
  const back = ((360 - turn) % 360) as PageTurn;
  return turnPoint(back, { x: (x - box.left) / box.width, y: (y - box.top) / box.height });
}

/** Fractions of the page on screen, in the original one. As exact as they came. */
export function uprightRect({ turn }: Sheet, rect: PageRect): PageRect {
  if (turn === 0) return rect;
  const { x, y, w, h } = turnBack(turn, rect);
  return { x: round(x), y: round(y), w: round(w), h: round(h) };
}

const round = (value: number) => Math.round(value * 1e5) / 1e5;

/** Whether the half of the page that has this copy of the text is the one showing the start of `range`, or of a mark on it. */
export function isShownIn(layer: Element, range: Range | Element): boolean {
  const half = layer.closest("[data-half]");
  const [first] = half ? range.getClientRects() : [];
  if (!half || !first) return true;
  const { left, right } = half.getBoundingClientRect();
  const middle = first.left + first.width / 2;
  return middle >= left && middle <= right;
}

/** Where a range starts in the original page. */
export function startIn(layer: Element, range: Range): Point | null {
  const [first] = range.getClientRects();
  return first ? pointIn(sheetOf(layer), { x: first.left + first.width / 2, y: first.top + first.height / 2 }) : null;
}
