import { describe, expect, it } from "vitest";
import type { Canvas } from "../contracts";
import { board, stroke, textCard, uuid } from "./fixtures";
import { redo, startHistory, step, undo } from "./history";
import { changesBetween, isEmptyChange, type Point } from "./model";
import {
  addStroke,
  boardBounds,
  firstStrokes,
  follow,
  isLong,
  MAX_STROKE_POINTS,
  nearView,
  nextTrail,
  outlinePath,
  removeStrokes,
  startTrail,
  strokeBounds,
  strokeOutline,
  strokePath,
  strokesAlong,
  strokesIn,
} from "./strokes";

const drawn = (...n: number[]) => ({ ...board([]), strokes: n.map((at) => stroke(at)) });
const eraseAlong = (canvas: Canvas, ...way: [Point, Point, number]) => removeStrokes(canvas, new Set(strokesAlong(canvas.strokes ?? [], ...way).map(({ id }) => id)));
const ids = (canvas: { strokes?: { id: string }[] }) => (canvas.strokes ?? []).map(({ id }) => id);

describe("the outline", () => {
  it("goes around the stroke, as wide as it is", () => {
    const outline = strokeOutline(stroke(1, { tool: "marker", size: 20, color: "#facc15" }));
    const ys = outline.map(([, y]) => y);
    expect(Math.min(...ys)).toBeCloseTo(90, 0);
    expect(Math.max(...ys)).toBeCloseTo(110, 0);
  });

  it("is always the same, and does not change the stroke", () => {
    const line = stroke(1, { pressures: [0.2, 0.5, 1] });
    const before = structuredClone(line);
    expect(strokeOutline(line)).toEqual(strokeOutline(structuredClone(line)));
    expect(line).toEqual(before);
  });

  it("is thicker where a real pen pressed more", () => {
    const thick = (pressure: number) => {
      const ys = strokeOutline(stroke(1, { size: 20, pressures: [pressure, pressure, pressure] })).map(([, y]) => y);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(thick(1)).toBeGreaterThan(thick(0.1));
  });

  it("shows a dot", () => {
    const path = strokePath(stroke(1, { points: [10, 10] }));
    expect(path).toMatch(/^M[-\d. ]+Q[-\d. ]+Z$/);
  });

  it("is a closed path with only numbers", () => {
    expect(outlinePath([])).toBe("");
    expect(outlinePath([[0, 0], [10, 0], [10, 10]])).toBe("M5 5Q0 0 5 0 10 0 10 5 10 10 5 5Z");
    expect(strokePath(stroke(1))).not.toMatch(/NaN|Infinity|e/);
  });

  it("is calculated once for each stroke", () => {
    const line = stroke(1);
    expect(strokeBounds(line)).toBe(strokeBounds(line));
  });
});

describe("drawing", () => {
  it("leaves out the points that look the same at this zoom", () => {
    const trail = startTrail({ x: 0, y: 0 }, null);
    expect(follow(trail, { x: 1, y: 0 }, null, 1)).toBe(false);
    expect(follow(trail, { x: 1, y: 0 }, null, 2)).toBe(true);
    expect(follow(trail, { x: 5.123, y: -7.777 }, null, 1)).toBe(true);
    expect(trail).toEqual({ points: [0, 0, 1, 0, 5.1, -7.8], pressures: null });
  });

  it("keeps the pressure of a real pen, one for each point", () => {
    const trail = startTrail({ x: 0, y: 0 }, 0.256);
    follow(trail, { x: 10, y: 0 }, 1.2, 1);
    expect(trail).toEqual({ points: [0, 0, 10, 0], pressures: [0.26, 1] });
  });

  it("stays on the board", () => {
    const trail = startTrail({ x: 2_000_000, y: -2_000_000 }, null);
    expect(trail.points).toEqual([1_000_000, -1_000_000]);
  });

  it("goes on in another stroke when it gets too long, without a gap", () => {
    const trail = startTrail({ x: 0, y: 0 }, 0.5);
    for (let at = 1; at < MAX_STROKE_POINTS - 1; at++) follow(trail, { x: at * 2, y: 0 }, 0.5, 1);
    expect(isLong(trail)).toBe(false);
    follow(trail, { x: 9_000, y: 3 }, 0.7, 1);
    expect(isLong(trail)).toBe(true);
    expect(nextTrail(trail)).toEqual({ points: [9_000, 3], pressures: [0.7] });
  });

  it("puts a new stroke after the others, even with the clock behind", () => {
    const late = stroke(1, { drawnAt: 8_000_000_000_000 });
    const { id: _, drawnAt: __, ...line } = stroke(2);
    const { strokes = [] } = addStroke({ ...board([]), strokes: [late] }, line);
    expect(strokes[0]).toBe(late);
    expect(strokes[1]?.drawnAt).toBe(8_000_000_000_001);
  });

  it("keeps the same part of the board in view for many moves in a row", () => {
    const from = nearView([0, 0, 1], 800, 600);
    expect(nearView([-100, 40, 1], 800, 600)).toEqual(from);
    expect(nearView([-5_000, 0, 1], 800, 600)).not.toEqual(from);
  });

  it("has all that is on the screen, and some around it, in the part in view", () => {
    for (const zoom of [0.1, 0.33, 1, 2.5]) {
      for (const at of [-90_000, -777, 0, 512, 100_003]) {
        const near = nearView([at, -at, zoom], 800, 600);
        const [left, top, w, h] = [-at / zoom, at / zoom, 800 / zoom, 600 / zoom];
        expect(near.x).toBeLessThanOrEqual(left - w / 2);
        expect(near.x + near.w).toBeGreaterThanOrEqual(left + w * 1.5);
        expect(near.y).toBeLessThanOrEqual(top - h / 2);
        expect(near.y + near.h).toBeGreaterThanOrEqual(top + h * 1.5);
      }
    }
  });

  it("finds the strokes that show in a part of the board, by any piece of them", () => {
    const strokes = [stroke(1), stroke(2), stroke(3)];
    expect(strokesIn(strokes, { x: 90, y: 150, w: 500, h: 60 })).toEqual([strokes[1]]);
    expect(strokesIn(strokes, { x: 200, y: 0, w: 500, h: 900 })).toEqual([]);
  });
});

describe("erasing", () => {
  it("takes the whole stroke it touches, and only that", () => {
    const canvas = drawn(1, 2, 3);
    const after = eraseAlong(canvas, { x: 50, y: 195 }, { x: 60, y: 195 }, 4);
    expect(ids(after)).toEqual([uuid(1_001), uuid(1_003)]);
    expect(after.strokes?.[0]).toBe(canvas.strokes[0]);
  });

  it("does not miss one crossed by a fast move", () => {
    expect(ids(eraseAlong(drawn(1, 2, 3), { x: 25, y: 0 }, { x: 25, y: 250 }, 1))).toEqual([uuid(1_003)]);
  });

  it("counts the width of the stroke", () => {
    const wide = { ...board([]), strokes: [stroke(1, { size: 40 })] };
    expect(ids(eraseAlong(wide, { x: 50, y: 122 }, { x: 50, y: 122 }, 3))).toEqual([]);
    expect(ids(eraseAlong(drawn(1), { x: 50, y: 122 }, { x: 50, y: 122 }, 3))).toHaveLength(1);
  });

  it("goes by the stroke and not by the rectangle around it", () => {
    const corner = { ...board([]), strokes: [stroke(1, { points: [0, 0, 100, 0, 100, 100] })] };
    expect(eraseAlong(corner, { x: 20, y: 80 }, { x: 30, y: 70 }, 5)).toBe(corner);
  });

  it("takes a dot", () => {
    const dot = { ...board([]), strokes: [stroke(1, { points: [10, 10] })] };
    expect(eraseAlong(dot, { x: 0, y: 10 }, { x: 20, y: 10 }, 1).strokes).toEqual([]);
  });

  it("leaves the same canvas when it touches nothing", () => {
    const canvas = drawn(1);
    expect(eraseAlong(canvas, { x: 0, y: 0 }, { x: 5, y: 5 }, 5)).toBe(canvas);
  });
});

describe("saving and undoing", () => {
  it("sends only the strokes that changed", () => {
    const saved = drawn(1, 2);
    const erased = eraseAlong(saved, { x: 0, y: 100 }, { x: 1, y: 100 }, 1);
    const next = { ...erased, strokes: [...(erased.strokes ?? []), stroke(3)] };
    const nothing = { nodes: [], edges: [], removedNodes: [], removedEdges: [] };
    expect(changesBetween(saved, next)).toEqual({ ...nothing, strokes: [stroke(3)], removedStrokes: [uuid(1_001)] });
    expect(isEmptyChange(changesBetween(saved, erased))).toBe(false);
    expect(isEmptyChange(changesBetween(saved, { ...saved }))).toBe(true);
  });

  it("says nothing of the drawing when only a card changed", () => {
    const saved = { ...drawn(1), nodes: [textCard(1)] };
    expect(Object.keys(changesBetween(saved, { ...saved, nodes: [] }))).not.toContain("strokes");
  });

  it("brings an erased stroke back to its place, as the same one", () => {
    const canvas = drawn(1, 2, 3);
    const erased = step(startHistory(canvas), eraseAlong(canvas, { x: 0, y: 100 }, { x: 1, y: 100 }, 1));
    const back = undo(erased);
    expect(back.now).toBe(canvas);
    expect(changesBetween(erased.now, back.now).strokes).toEqual([stroke(1)]);
    expect(redo(back).now).toBe(erased.now);
  });
});

it("opens a full board in parts, each with about as many points", () => {
  const long = (n: number) => stroke(n, { points: Array(200).fill(0) });
  const strokes = [long(1), long(2), long(3)];
  expect(firstStrokes(strokes, 250)).toBe(2);
  expect(firstStrokes(strokes, 300)).toBe(3);
  // One longer than a part still comes.
  expect(firstStrokes(strokes, 50)).toBe(1);
  expect(firstStrokes(strokes, Infinity)).toBe(3);
  expect(firstStrokes([], 50)).toBe(0);
});

it("knows the rectangle around the cards and the drawing", () => {
  expect(boardBounds(board([]))).toBeNull();
  expect(boardBounds(drawn(1))).toEqual({ x: -2, y: 98, w: 104, h: 4 });
  expect(boardBounds({ ...drawn(5), nodes: [textCard(1)] })).toEqual({ x: -2, y: 0, w: 502, h: 502 });
});
