import { describe, expect, it } from "vitest";
import { isSpread, type PdfShape, rowScale } from "./fit";
import { buildLayout, MAX_ZOOM, PAGE_GAP } from "./layout";

const PAGE = { width: 600, height: 800 };
const shape = (next: Partial<PdfShape>): PdfShape => ({ fit: "page", zoom: 1, pages: "auto", ...next });
const layoutIn = (viewport: { width: number; height: number }, next: Partial<PdfShape>, sizes = [PAGE, PAGE, PAGE]) => {
  const spread = isSpread(shape(next), viewport, sizes[1]);
  return { spread, ...buildLayout(sizes, rowScale(shape(next), viewport, spread), spread) };
};

describe("fit", () => {
  it("shows the whole page, whichever side is the short one", () => {
    const wide = layoutIn({ width: 1000, height: 424 }, { pages: "one" });
    expect(wide.heights[0]).toBeCloseTo(424 - 2 * PAGE_GAP);
    const tall = layoutIn({ width: 324, height: 2000 }, { pages: "one" });
    expect(tall.widths[0]).toBeCloseTo(324 - 2 * PAGE_GAP);
  });

  it("fills the width, for one page and for two", () => {
    expect(layoutIn({ width: 1224, height: 500 }, { fit: "width", pages: "one" }).widths[0]).toBeCloseTo(1200);
    const two = layoutIn({ width: 1224, height: 500 }, { fit: "width", pages: "two" });
    expect(two.widths).toEqual([600, 600, 600]);
    expect(two.width).toBeCloseTo(1224 - 2 * PAGE_GAP);
  });

  it("shows the whole pair, whichever side is the short one", () => {
    const wide = layoutIn({ width: 2000, height: 424 }, { pages: "two" });
    expect(wide.rows[1]).toMatchObject({ height: 400, width: 600 });
    const tall = layoutIn({ width: 624, height: 2000 }, { pages: "two" });
    expect(tall.rows[1]).toMatchObject({ height: 400, width: 600 });
  });

  it("fits each page of another size on its own", () => {
    const map = { width: 1600, height: 800 };
    const { widths, heights } = layoutIn({ width: 824, height: 824 }, { pages: "one" }, [PAGE, map, PAGE]);
    expect(heights[0]).toBeCloseTo(800);
    expect([widths[1], heights[1]]).toEqual([800, 400]);
  });

  it("keeps the chosen zoom, also while the window is not measured", () => {
    expect(layoutIn({ width: 1000, height: 500 }, { fit: "zoom", zoom: 1.5, pages: "one" }).scales).toEqual([1.5, 1.5, 1.5]);
    expect(layoutIn({ width: 0, height: 0 }, { zoom: 1 })).toMatchObject({ spread: false, scales: [1, 1, 1] });
  });

  it("never gets smaller than nothing in a tiny window", () => {
    for (const scale of layoutIn({ width: 10, height: 10 }, {}).scales) expect(scale).toBeGreaterThan(0);
  });
});

describe("two pages by the width of the window", () => {
  const spreadAt = (width: number, next: Partial<PdfShape> = {}) => layoutIn({ width, height: 824 }, next).spread;

  it("goes from one to two as the window grows", () => {
    expect([600, 800, 1236, 1920].map((width) => spreadAt(width))).toEqual([false, false, true, true]);
    expect([800, 1100, 1300].map((width) => spreadAt(width, { fit: "width" }))).toEqual([false, false, true]);
    expect([1200, 1224].map((width) => spreadAt(width, { fit: "zoom" }))).toEqual([false, true]);
  });

  it("keeps wide pages, such as slides, alone", () => {
    expect(layoutIn({ width: 1600, height: 900 }, {}, [PAGE, { width: 960, height: 540 }]).spread).toBe(false);
  });

  it("obeys the user in any window", () => {
    expect(spreadAt(400, { pages: "two" })).toBe(true);
    expect(spreadAt(2000, { pages: "one" })).toBe(false);
  });
});

describe("fit with a larger interface", () => {
  // The same window of 1200 by 500 screen pixels, seen by the page as 800 by 333.
  const viewport = { width: 800, height: 333 };

  it("keeps the two pages that had room at 100%", () => {
    expect(isSpread(shape({ fit: "width" }), { width: 1200, height: 500 }, PAGE)).toBe(true);
    expect(isSpread(shape({ fit: "width", uiScale: 150 }), viewport, PAGE)).toBe(true);
  });

  it("stops at the largest zoom as seen on the screen", () => {
    const scale = rowScale(shape({ fit: "width", pages: "one", uiScale: 150 }), { width: 100_000, height: 500 }, false);
    expect(scale([PAGE])).toBeCloseTo(MAX_ZOOM / 1.5);
  });
});
