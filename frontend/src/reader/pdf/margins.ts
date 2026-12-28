// Finds the blank margins of the pages, from small drawings of them.
import type { PageRect, PdfPageView } from "../../contracts";

/** What a canvas gives: four bytes per pixel. */
export interface Pixels {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/** Closer than this to the color of the paper, it is paper: stains, shadows, a soft background. */
const PAPER = 28;
/** Fewer printed neighbors than this, and it is a speck. */
const NEIGHBORS = 2;
/** Blank kept around the ink: small drawings lose the thin ends of the letters. */
const AIR = 2;
/** One page in so many may be printed to the edges, such as a plate, without opening the area. */
const UNUSUAL = 10;
/** The same limit as Rust's. */
const MIN_SIDE = 0.1;
/** Pages measured of each side of the book. */
const SAMPLES = 10;

/** Where something is printed, in fractions of the page; null in a blank page. */
export function inkOf({ data, width, height }: Pixels): PageRect | null {
  const paper = paperOf({ data, width, height });
  const isInk = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const at = (y * width + x) * 4;
    return paper.some((value, channel) => Math.abs((data[at + channel] ?? 0) - value) > PAPER);
  };
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isInk(x, y) || isSpeck(isInk, x, y)) continue;
      [left, right] = [Math.min(left, x), Math.max(right, x)];
      [top, bottom] = [Math.min(top, y), y];
    }
  }
  if (right < 0) return null;
  const [x, y] = [Math.max(left - AIR, 0), Math.max(top - AIR, 0)];
  const [endX, endY] = [Math.min(right + 1 + AIR, width), Math.min(bottom + 1 + AIR, height)];
  return { x: x / width, y: y / height, w: (endX - x) / width, h: (endY - y) / height };
}

function isSpeck(isInk: (x: number, y: number) => boolean, x: number, y: number): boolean {
  let found = 0;
  for (let down = -1; down <= 1; down++)
    for (let across = -1; across <= 1; across++) if ((down || across) && isInk(x + across, y + down) && ++found >= NEIGHBORS) return false;
  return true;
}

/** The color of most of the border of the page. */
function paperOf({ data, width, height }: Pixels): number[] {
  const border: number[] = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y++) border.push(y * width, y * width + width - 1);
  return [0, 1, 2].map((channel) => {
    const values = border.map((at) => data[at * 4 + channel] ?? 0).sort((a, b) => a - b);
    return values[values.length >> 1] ?? 255;
  });
}

/** One area for the odd pages and another for the even ones, so the zoom does not jump. Null when no page has anything. */
export function contentOf(inks: { page: number; ink: PageRect | null }[]): PdfPageView["content"] {
  // Page 1, an odd one, has the index 0.
  const side = (parity: number) => commonOf(inks.flatMap(({ page, ink }) => (ink && page % 2 === parity ? [ink] : [])));
  const [odd, even] = [side(0), side(1)];
  if (!odd && !even) return null;
  return { odd: (odd ?? even) as PageRect, even: (even ?? odd) as PageRect };
}

/** All of the pages fit in it, but for the unusual ones. */
function commonOf(inks: PageRect[]): PageRect | null {
  if (inks.length === 0) return null;
  const outermost = (edges: number[]) => edges.sort((a, b) => a - b)[Math.floor(inks.length / UNUSUAL)] ?? 0;
  const [x, w] = atLeast(outermost(inks.map((ink) => ink.x)), -outermost(inks.map((ink) => -ink.x - ink.w)));
  const [y, h] = atLeast(outermost(inks.map((ink) => ink.y)), -outermost(inks.map((ink) => -ink.y - ink.h)));
  return { x, y, w, h };
}

/** From where to where, as a start and a length that Rust takes. */
function atLeast(start: number, end: number): [start: number, length: number] {
  const missing = Math.max(MIN_SIDE - (end - start), 0);
  const from = Math.min(Math.max(start - missing / 2, 0), 1 - MIN_SIDE);
  return [from, Math.min(Math.max(end - from, MIN_SIDE), 1 - from)];
}

/** Pages to measure, spread over the book and as many of one side as of the other. */
export function samplePages(count: number): number[] {
  const pairs = Math.ceil(count / 2);
  const taken = Math.min(pairs, SAMPLES);
  const first = Array.from({ length: taken }, (_, at) => Math.floor(((at + 0.5) * pairs) / taken) * 2);
  return first.flatMap((page) => [page, page + 1]).filter((page) => page < count);
}
