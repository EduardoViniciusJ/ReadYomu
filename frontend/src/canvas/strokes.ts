import { getStroke } from "perfect-freehand";
import type { Canvas, CanvasStroke } from "../contracts";
import type { Point, Rect } from "./model";

// The rules of the drawing, without a screen. As in model.ts, nothing changes in place: a
// stroke is the same object while it is the same, and what is calculated from it is kept.

/** The limit is Rust's (crates/domain/src/canvas/stroke.rs). */
export const MAX_STROKE_POINTS = 2_000;
const MAX_PLACE = 1_000_000;

/** Points closer than this, on the screen, look the same. */
const NEAR = 1.5;

/** What a stroke looks like: enough to draw it anywhere. */
export type StrokeShape = Pick<CanvasStroke, "tool" | "size" | "points" | "pressures">;

/** The polygon around a stroke, on the board. The same stroke always gives the same one. */
export function strokeOutline({ tool, size, points, pressures }: StrokeShape): [number, number][] {
  const places = Array.from({ length: points.length / 2 }, (_, at) => [points[at * 2] ?? 0, points[at * 2 + 1] ?? 0, pressures?.[at] ?? 0.5]);
  const pen = tool === "pen";
  // Without a real pen, a fast stroke is thinner. A marker is as wide everywhere.
  return getStroke(places, { size, thinning: pen ? 0.5 : 0, simulatePressure: pen && !pressures, smoothing: 0.5, streamline: 0.4, last: true });
}

/** The outline as the `d` of an SVG path, with curves through the middle of each side. */
export function outlinePath(outline: [number, number][]): string {
  const [first] = outline;
  if (!first) return "";
  const tenth = (value: number) => Math.round(value * 10) / 10;
  const curves = outline.map(([x, y], at) => {
    const [nextX, nextY] = outline[(at + 1) % outline.length] ?? first;
    return `${tenth(x)} ${tenth(y)} ${tenth((x + nextX) / 2)} ${tenth((y + nextY) / 2)}`;
  });
  const [lastX, lastY] = outline.at(-1) ?? first;
  return `M${tenth((lastX + first[0]) / 2)} ${tenth((lastY + first[1]) / 2)}Q${curves.join(" ")}Z`;
}

function kept<T>(calculate: (stroke: CanvasStroke) => T) {
  const known = new WeakMap<CanvasStroke, T>();
  return (stroke: CanvasStroke): T => {
    const old = known.get(stroke);
    if (old !== undefined) return old;
    const value = calculate(stroke);
    known.set(stroke, value);
    return value;
  };
}

export const strokePath = kept((stroke) => outlinePath(strokeOutline(stroke)));

/** The rectangle around a stroke, its width included. */
export const strokeBounds = kept(({ points, size }): Rect => {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let at = 0; at < points.length; at += 2) {
    const [x = 0, y = 0] = [points[at], points[at + 1]];
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { x: left - size / 2, y: top - size / 2, w: right - left + size, h: bottom - top + size };
});

/** Around everything on the board, cards and drawing; null for an empty one. */
export function boardBounds({ nodes, strokes = [] }: Canvas): Rect | null {
  const rects = [...nodes, ...strokes.map(strokeBounds)];
  if (rects.length === 0) return null;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y, w, h } of rects) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + w);
    bottom = Math.max(bottom, y + h);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/**
 * What is on the screen and as much again around it, in steps: the same rectangle for many
 * moves in a row, so the drawing is not chosen again at each one.
 */
export function nearView([x, y, zoom]: readonly [number, number, number], width: number, height: number): Rect {
  const near = (from: number, size: number) => {
    const step = 2 ** Math.ceil(Math.log2(Math.max(size, 1)));
    return [Math.floor(from / step - 0.5) * step, 3 * step] as const;
  };
  const [[left, w], [top, h]] = [near(-x / zoom, width / zoom), near(-y / zoom, height / zoom)];
  return { x: left, y: top, w, h };
}

/** The strokes that show in a part of the board. */
export const strokesIn = (strokes: CanvasStroke[], { x, y, w, h }: Rect) =>
  strokes.filter((stroke) => {
    const bounds = strokeBounds(stroke);
    return bounds.x < x + w && bounds.x + bounds.w > x && bounds.y < y + h && bounds.y + bounds.h > y;
  });

/** After the ones already there, whatever the clock of the computer says. */
export function addStroke(canvas: Canvas, stroke: Omit<CanvasStroke, "id" | "drawnAt">): Canvas {
  const strokes = canvas.strokes ?? [];
  const drawnAt = Math.max(Date.now(), (strokes.at(-1)?.drawnAt ?? 0) + 1);
  return { ...canvas, strokes: [...strokes, { ...stroke, id: crypto.randomUUID(), drawnAt }] };
}

/** The strokes that a way from one point to the other, `radius` wide, touches. */
export const strokesAlong = (strokes: CanvasStroke[], from: Point, to: Point, radius: number) => strokes.filter((stroke) => touches(stroke, from, to, radius));

export function removeStrokes(canvas: Canvas, ids: ReadonlySet<string>): Canvas {
  const strokes = canvas.strokes ?? [];
  const left = strokes.filter(({ id }) => !ids.has(id));
  return left.length === strokes.length ? canvas : { ...canvas, strokes: left };
}

/** How many strokes, from the first, have at most this many points in all; at least one. */
export function firstStrokes(strokes: CanvasStroke[], points: number): number {
  let left = points;
  const end = strokes.findIndex((stroke) => (left -= stroke.points.length / 2) < 0);
  return end === -1 ? strokes.length : Math.max(1, end);
}

function touches(stroke: CanvasStroke, from: Point, to: Point, radius: number): boolean {
  const { x, y, w, h } = strokeBounds(stroke);
  const outside =
    Math.max(from.x, to.x) + radius < x || Math.min(from.x, to.x) - radius > x + w || Math.max(from.y, to.y) + radius < y || Math.min(from.y, to.y) - radius > y + h;
  if (outside) return false;
  const reach = radius + stroke.size / 2;
  const { points } = stroke;
  const point = (at: number): Point => ({ x: points[at] ?? 0, y: points[at + 1] ?? 0 });
  if (points.length === 2) return toSegment(point(0), from, to) <= reach;
  for (let at = 0; at + 3 < points.length; at += 2) if (between(point(at), point(at + 2), from, to) <= reach) return true;
  return false;
}

/** How far two segments are. */
function between(a: Point, b: Point, c: Point, d: Point): number {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
  return Math.min(toSegment(a, c, d), toSegment(b, c, d), toSegment(c, a, b), toSegment(d, a, b));
}

function toSegment(p: Point, a: Point, b: Point): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = dx * dx + dy * dy;
  const along = length === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length));
  return Math.hypot(p.x - a.x - along * dx, p.y - a.y - along * dy);
}

/** The points of a stroke while it is drawn. */
export interface Trail {
  points: number[];
  /** Null without a real pen. */
  pressures: number[] | null;
}

const place = (value: number) => Math.min(MAX_PLACE, Math.max(-MAX_PLACE, Math.round(value * 10) / 10));

export const startTrail = ({ x, y }: Point, pressure: number | null): Trail => ({
  points: [place(x), place(y)],
  pressures: pressure === null ? null : [press(pressure)],
});

const press = (pressure: number) => Math.min(1, Math.max(0, Math.round(pressure * 100) / 100));

/** Goes on in place, for speed. A point that would look the same is left out. */
export function follow(trail: Trail, { x, y }: Point, pressure: number | null, zoom: number): boolean {
  const { points, pressures } = trail;
  const [lastX = 0, lastY = 0] = points.slice(-2);
  if (Math.hypot(x - lastX, y - lastY) * zoom < NEAR) return false;
  points.push(place(x), place(y));
  pressures?.push(press(pressure ?? 0.5));
  return true;
}

export const isLong = ({ points }: Trail) => points.length / 2 >= MAX_STROKE_POINTS;

/** What goes on from the end of a long one, without a gap. */
export const nextTrail = ({ points, pressures }: Trail): Trail => ({ points: points.slice(-2), pressures: pressures?.slice(-1) ?? null });
