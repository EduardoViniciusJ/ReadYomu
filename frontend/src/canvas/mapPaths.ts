import type { Rect } from "./model";

// The map of a board with many cards, without a screen. The numbers are the ones of the
// library's map, so nothing jumps when a board grows into this one.

export const MAP_SIZE = { width: 140, height: 96 };

/** As CSS; empty: the one of a card without a color. */
export type MapColor = string;

/** Around everything, in pixels of the map. */
const MARGIN = 5;

/** All the cards of a color in one path. The colors come in the order they first show up. */
export function mapPaths(cards: (Rect & { color: MapColor })[]): { paths: Map<MapColor, string>; bounds: Rect | null } {
  const parts = new Map<MapColor, string[]>();
  let bounds: Rect | null = null;
  for (const card of cards) {
    const { x, y, w, h, color } = card;
    const part = parts.get(color) ?? [];
    if (part.length === 0) parts.set(color, part);
    part.push(`M${x} ${y}h${w}v${h}h${-w}z`);
    bounds = bounds ? union(bounds, card) : { x, y, w, h };
  }
  return { paths: new Map([...parts].map(([color, part]) => [color, part.join("")])), bounds };
}

/** What the map shows: everything, what is on the screen too. `scale`: how much of the board is in a pixel of the map. */
export function mapView(bounds: Rect | null, seen: Rect): { view: Rect; scale: number } {
  const all = bounds ? union(bounds, seen) : seen;
  const scale = Math.max(all.w / MAP_SIZE.width, all.h / MAP_SIZE.height);
  const [w, h] = [(MAP_SIZE.width + 2 * MARGIN) * scale, (MAP_SIZE.height + 2 * MARGIN) * scale];
  return { view: { x: all.x - (w - all.w) / 2, y: all.y - (h - all.h) / 2, w, h }, scale };
}

function union(a: Rect, b: Rect): Rect {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
