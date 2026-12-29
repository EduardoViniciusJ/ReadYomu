// The pieces of the pages the reader shows: a page turned, without its margins, or half of
// a sheet. Everything saved stays in the original page, and these are the ways there and back.
import type { PageRect, PageTurn, PdfPageView } from "../../contracts";
import { pdfProgress } from "../highlightNav/progress";
import type { PageSize, PdfPosition } from "./layout";

export interface Point {
  x: number;
  y: number;
}

export interface Piece {
  page: number;
  turn: PageTurn;
  half: "first" | "second" | null;
  /** What it shows, in fractions of the original page. */
  area: PageRect;
  /** As it is on screen, at zoom 1. */
  size: PageSize;
}

/** The part of the book on screen: a piece and how far down it, from 0 to 1. */
export interface PieceSpot {
  piece: number;
  down: number;
}

const WHOLE: PageRect = { x: 0, y: 0, w: 1, h: 1 };
/** A piece narrower than this part of what it could show would be a sliver on screen. */
const MIN_SHARE = 0.1;

export const PLAIN_VIEW: PdfPageView = { cropMargins: false, splitPages: false, turn: 0, pageTurns: [], content: null };

/** `inks` has what is printed on the pages already drawn: more than the margins leave is never cut. */
export function piecesOf(sizes: PageSize[], view: PdfPageView, inks: ReadonlyMap<number, PageRect> = new Map()): Piece[] {
  const own = new Map(view.pageTurns.map(({ page, turn }) => [page, turn]));
  return sizes.flatMap((size, page) => {
    const turn = own.get(page) ?? view.turn;
    const turned = isSideways(turn) ? { width: size.height, height: size.width } : size;
    const content = contentOfPage(page, view, inks.get(page));
    const pieceOf = (half: Piece["half"]): Piece => {
      const all = turnBack(turn, slotOf(half));
      const area = (content && shared(all, content)) ?? all;
      const shown = turnRect(turn, area);
      return { page, turn, half, area, size: { width: turned.width * shown.w, height: turned.height * shown.h } };
    };
    // Only a sheet wider than tall is two pages, so the covers and the plates stay whole.
    return view.splitPages && turned.width > turned.height ? [pieceOf("first"), pieceOf("second")] : [pieceOf(null)];
  });
}

/** Page 1, an odd one, has the index 0. */
function contentOfPage(page: number, { cropMargins, content }: PdfPageView, ink: PageRect | undefined): PageRect | null {
  if (!cropMargins || !content) return null;
  const common = page % 2 === 0 ? content.odd : content.even;
  return ink ? union(common, ink) : common;
}

/** What a piece has of the turned page. */
function slotOf(half: Piece["half"]): PageRect {
  if (half === null) return WHOLE;
  return { x: half === "first" ? 0 : 0.5, y: 0, w: 0.5, h: 1 };
}

export const isSideways = (turn: PageTurn) => turn === 90 || turn === 270;

/** The page as it always was: nothing to add to its height. */
export const isUpright = ({ turn, half }: Piece) => turn === 0 && half === null;

/** Also with its margins. */
export const isWhole = (piece: Piece) => isUpright(piece) && piece.area.w === 1 && piece.area.h === 1;

/** A point of the original page in the page turned clockwise. */
export function turnPoint(turn: PageTurn, { x, y }: Point): Point {
  if (turn === 90) return { x: 1 - y, y: x };
  if (turn === 180) return { x: 1 - x, y: 1 - y };
  if (turn === 270) return { x: y, y: 1 - x };
  return { x, y };
}

const opposite = (turn: PageTurn) => ((360 - turn) % 360) as PageTurn;

export function turnRect(turn: PageTurn, { x, y, w, h }: PageRect): PageRect {
  const [a, b] = [turnPoint(turn, { x, y }), turnPoint(turn, { x: x + w, y: y + h })];
  return between(a, b);
}

/** From the turned page to the original one. */
export const turnBack = (turn: PageTurn, rect: PageRect) => turnRect(opposite(turn), rect);

function between(a: Point, b: Point): PageRect {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, w: Math.max(a.x, b.x) - x, h: Math.max(a.y, b.y) - y };
}

export function union(a: PageRect, b: PageRect): PageRect {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return between({ x, y }, { x: Math.max(a.x + a.w, b.x + b.w), y: Math.max(a.y + a.h, b.y + b.h) });
}

/** The part of `all` with something printed; null when it is too little to show alone. */
function shared(all: PageRect, content: PageRect): PageRect | null {
  const [x, y] = [Math.max(all.x, content.x), Math.max(all.y, content.y)];
  const w = Math.min(all.x + all.w, content.x + content.w) - x;
  const h = Math.min(all.y + all.h, content.y + content.h) - y;
  return w < all.w * MIN_SHARE || h < all.h * MIN_SHARE ? null : { x, y, w, h };
}

/** From fractions of the original page to fractions of the piece; outside of it, below 0 or above 1. */
export function toPiece({ turn, area }: Piece, point: Point): Point {
  const [shown, at] = [turnRect(turn, area), turnPoint(turn, point)];
  return { x: (at.x - shown.x) / shown.w, y: (at.y - shown.y) / shown.h };
}

/** The way back. */
export function toPage({ turn, area }: Piece, { x, y }: Point): Point {
  const shown = turnRect(turn, area);
  return turnPoint(opposite(turn), { x: shown.x + x * shown.w, y: shown.y + y * shown.h });
}

const corners = ({ x, y, w, h }: PageRect) => [{ x, y }, { x: x + w, y: y + h }] as const;

export function rectToPiece(piece: Piece, rect: PageRect): PageRect {
  const [start, end] = corners(rect);
  return between(toPiece(piece, start), toPiece(piece, end));
}

export function rectToPage(piece: Piece, rect: PageRect): PageRect {
  const [start, end] = corners(rect);
  return between(toPage(piece, start), toPage(piece, end));
}

const clamp = (value: number) => Math.min(Math.max(value, 0), 1);
const thousandths = (value: number) => Math.round(clamp(value) * 1000);

/** Where a spot is in the original page, to be saved. */
export function placeAt(pieces: Piece[], { piece: index, down }: PieceSpot): PdfPosition {
  const piece = pieces[index];
  if (!piece) return { page: 0, offset: 0 };
  const shown = turnRect(piece.turn, piece.area);
  const slot = slotOf(piece.half);
  // The blank cut from the top and the bottom counts as part of the page.
  const y = down <= 0 ? 0 : down >= 1 ? 1 : shown.y + down * shown.h;
  const point = turnPoint(opposite(piece.turn), { x: slot.x + slot.w / 2, y });
  const place = { page: piece.page, offset: thousandths(point.y) };
  return isUpright(piece) ? place : { ...place, x: thousandths(point.x) };
}

/** The spot that shows a place, or the nearest one. */
export function spotOf(pieces: Piece[], { page, offset, x, isTarget }: PdfPosition): PieceSpot {
  const index = firstOf(pieces, page);
  const piece = pieces[index];
  if (!piece) return { piece: Math.max(pieces.length - 1, 0), down: 0 };
  // Without `x` the place is of the upright page: its top is the top in any turn, and
  // sideways its height does not tell how far down the screen it is.
  const isTop = (x === undefined || isTarget) && (offset <= 0 || isSideways(piece.turn));
  if (x === undefined && isTop) return { piece: index, down: 0 };
  const point = { x: (x ?? 0) / 1000, y: offset / 1000 };
  const at = turnPoint(piece.turn, point);
  const isSecond = piece.half !== null && x !== undefined && at.x > 0.5;
  const found = isSecond ? index + 1 : index;
  return { piece: found, down: isTop ? 0 : clamp(toPiece(pieces[found] ?? piece, point).y) };
}

/** The first piece of a page; past the last page, none. The pieces are in the order of the pages. */
function firstOf(pieces: Piece[], page: number): number {
  let [low, high] = [0, pieces.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((pieces[middle] as Piece).page < page) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** How much of the book comes before a spot, from 0 to 1, in the order of reading. */
export function progressAt(pieces: Piece[], { piece: index, down }: PieceSpot): number {
  const [piece, last] = [pieces[index], pieces.at(-1)];
  if (!piece || !last) return 0;
  const part = piece.half === null ? down : (down + (piece.half === "second" ? 1 : 0)) / 2;
  return Math.min((piece.page + part) / (last.page + 1), 1);
}

/** Where a place is in the progress bar: what the footer says when it is at the top of the screen. */
export function progressOf(pieces: Piece[], place: PdfPosition): number | null {
  const last = pieces.at(-1);
  if (!last) return null;
  const spot = spotOf(pieces, place);
  const piece = pieces[spot.piece];
  if (!piece || isUpright(piece)) return pdfProgress({ segment: place.page, offset: place.offset }, last.page + 1);
  return progressAt(pieces, spot);
}

/** Thousandths of the piece left above a highlight jumped to. */
const ABOVE_HIGHLIGHT = 30;

/** The place to go to for a highlight to be near the top; `line` is its first one. */
export function placeAbove(pieces: Piece[], place: PdfPosition, line?: PageRect): PdfPosition {
  const spot = spotOf(pieces, place);
  const piece = pieces[spot.piece];
  // In a turned page, the top of the line on screen is one of its sides.
  const top = piece && line && !isUpright(piece) ? rectToPiece(piece, line).y : spot.down;
  return placeAt(pieces, { piece: spot.piece, down: clamp(top - ABOVE_HIGHLIGHT / 1000) });
}

/** How far the user has seen, never before `start`: Rust refuses that. */
export function seenUntil(pieces: Piece[], start: PieceSpot, end: PieceSpot): PdfPosition {
  const from = placeAt(pieces, start);
  const { page, offset } = placeAt(pieces, end);
  if (page < from.page) return { page: from.page, offset: from.offset };
  // Before the second half comes the whole first one, down to the bottom of the page.
  if (pieces[end.piece]?.half === "second") return { page, offset: 1000 };
  return { page, offset: page === from.page ? Math.max(offset, from.offset) : offset };
}

/** Whether a place is on screen. The end of the screen already belongs to the next one. */
export function isBetween(pieces: Piece[], place: PdfPosition, start: PieceSpot, end: PieceSpot): boolean {
  const spot = spotOf(pieces, place);
  const from = compare(spot, start);
  // A place is kept in thousandths of the page.
  return Math.abs(from) < 0.002 || (from > 0 && compare(spot, end) < 0);
}

const compare = (a: PieceSpot, b: PieceSpot) => a.piece + a.down - (b.piece + b.down);
