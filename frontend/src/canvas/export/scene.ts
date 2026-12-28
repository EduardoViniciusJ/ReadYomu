import type { Rect } from "../model";

// The board as a list of what to draw, in order, on the board's own places. It knows
// nothing of the screen nor of files: readBoard.ts makes it; svg.ts and png.ts paint it.

export interface Paint {
  /** `#rrggbb`. */
  hex: string;
  /** From 0 to 1. */
  alpha: number;
}

export interface Clip extends Rect {
  /** Of its corners. */
  radius: number;
}

export type Item =
  | (Rect & { kind: "box"; radius: number; fill: Paint | null; stroke: Paint | null; width: number })
  | { kind: "path"; d: string; fill: Paint | null; stroke: Paint | null; width: number }
  /** One line. `y` is where its letters stand. */
  | { kind: "text"; x: number; y: number; text: string; size: number; weight: string; family: string; color: Paint; clip: Clip | null }
  | (Rect & { kind: "picture"; id: string; clip: Clip });

export interface Scene {
  bounds: Rect;
  background: Paint;
  items: Item[];
}

/** The space around the board in the file. */
const MARGIN = 40;

export function boundsOf(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y, w, h } of rects) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + w);
    bottom = Math.max(bottom, y + h);
  }
  const [x, y] = [Math.floor(left - MARGIN), Math.floor(top - MARGIN)];
  return { x, y, w: Math.ceil(right + MARGIN) - x, h: Math.ceil(bottom + MARGIN) - y };
}

/** The part of a that is in b too; null when there is none. */
export function overlap(a: Rect, b: Rect): Rect | null {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  const [w, h] = [Math.min(a.x + a.w, b.x + b.w) - x, Math.min(a.y + a.h, b.y + b.h) - y];
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

export const isInside = (a: Rect, b: Rect) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

/** A picture inside a box, whole and in the middle, as `object-fit: contain` does. */
export function contained(box: Rect, width: number, height: number): Rect {
  const scale = Math.min(box.w / width, box.h / height);
  const [w, h] = [width * scale, height * scale];
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/** `M x,y C x,y x,y x,y`, as the library writes an arrow. */
function curveOf(d: string): [number, number][] | null {
  const numbers = d.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g)?.map(Number) ?? [];
  if (numbers.length !== 8) return null;
  return [0, 2, 4, 6].map((at) => [numbers[at] ?? 0, numbers[at + 1] ?? 0]);
}

/** The triangle at the end of an arrow, in units of the width of its line, as canvas.css and the library draw it. */
const HEAD = { back: 5, side: 4, scale: 0.9 };

export function arrowHead(d: string, width: number): string {
  const [, , from, end] = curveOf(d) ?? [];
  if (!from || !end) return "";
  const angle = Math.atan2(end[1] - from[1], end[0] - from[0]);
  const at = (back: number, side: number) => {
    const [x, y] = [-back * HEAD.scale * width, side * HEAD.scale * width];
    return `${tenth(end[0] + x * Math.cos(angle) - y * Math.sin(angle))} ${tenth(end[1] + x * Math.sin(angle) + y * Math.cos(angle))}`;
  };
  return `M${at(HEAD.back, -HEAD.side)}L${at(0, 0)}L${at(HEAD.back, HEAD.side)}Z`;
}

/** Around an arrow: it may go further than what it connects. */
export function curveBounds(d: string): Rect | null {
  const points = curveOf(d);
  if (!points) return null;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let step = 0; step <= 20; step++) {
    const t = step / 20;
    const shares = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
    const [x, y] = [0, 1].map((axis) => points.reduce((sum, point, at) => sum + (point[axis] ?? 0) * (shares[at] ?? 0), 0)) as [number, number];
    [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)];
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

export function shapePath(shape: "ellipse" | "diamond", { x, y, w, h }: Rect): string {
  const [middle, center] = [x + w / 2, y + h / 2];
  if (shape === "diamond") return `M${middle} ${y}L${x + w} ${center}L${middle} ${y + h}L${x} ${center}Z`;
  const arc = `A${w / 2} ${h / 2} 0 1 1 `;
  return `M${x} ${center}${arc}${x + w} ${center}${arc}${x} ${center}Z`;
}

/** Enough for twice the size, and the file stays small. */
export const tenth = (value: number) => Math.round(value * 100) / 100;
