import { describe, expect, it } from "vitest";
import { MAP_SIZE, mapPaths, mapView } from "./mapPaths";

const card = (x: number, y: number, color = "") => ({ x, y, w: 100, h: 50, color });

describe("the map of a big board", () => {
  it("joins the cards of each color, and knows where they all are", () => {
    const { paths, bounds } = mapPaths([card(0, 0), card(300, -20, "#ff0000"), card(-10, 200)]);
    expect([...paths]).toEqual([
      ["", "M0 0h100v50h-100zM-10 200h100v50h-100z"],
      ["#ff0000", "M300 -20h100v50h-100z"],
    ]);
    expect(bounds).toEqual({ x: -10, y: -20, w: 410, h: 270 });
  });

  it("shows everything, what is on the screen too, with the same margin all around", () => {
    const { view, scale } = mapView({ x: 0, y: 0, w: 14_000, h: 100 }, { x: 0, y: -100, w: 800, h: 600 });
    expect(scale).toBe(100);
    expect(view).toEqual({ x: -500, y: 200 - 53 * 100, w: 15_000, h: 10_600 });
    expect(view.w / scale).toBe(MAP_SIZE.width + 10);
  });

  it("has only what is on the screen when there is no card", () => {
    expect(mapPaths([]).bounds).toBeNull();
    expect(mapView(null, { x: 5, y: 5, w: 1_400, h: 10 }).scale).toBe(10);
  });
});
