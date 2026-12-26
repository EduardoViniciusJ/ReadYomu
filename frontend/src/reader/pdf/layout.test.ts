import { describe, expect, it } from "vitest";
import { buildLayout, endAt, nextZoom, onlyRow, PAGE_GAP, positionAt, scrollTopFor, visiblePages } from "./layout";

// Three pages of 100 x 200 at zoom 1, the middle one twice as tall.
const SIZES = [
  { width: 100, height: 200 },
  { width: 100, height: 400 },
  { width: 100, height: 200 },
];

describe("buildLayout", () => {
  it("stacks the pages with a gap and scales them", () => {
    const layout = buildLayout(SIZES, 2);
    expect(layout.tops).toEqual([PAGE_GAP, PAGE_GAP * 2 + 400, PAGE_GAP * 3 + 1200]);
    expect(layout.heights).toEqual([400, 800, 400]);
    expect(layout.total).toBe(PAGE_GAP * 4 + 1600);
    expect(layout.width).toBe(200);
  });
});

describe("visiblePages", () => {
  const layout = buildLayout(SIZES, 1);
  const secondTop = layout.tops[1] ?? 0;

  it("keeps only the pages on screen plus the overscan", () => {
    expect(visiblePages(layout, 0, 100, 0)).toEqual({ first: 0, last: 0 });
    expect(visiblePages(layout, secondTop + 10, 100, 0)).toEqual({ first: 1, last: 1 });
    expect(visiblePages(layout, secondTop + 10, 100, 1)).toEqual({ first: 0, last: 2 });
  });

  it("includes every page the viewport crosses", () => {
    expect(visiblePages(layout, 150, 400, 0)).toEqual({ first: 0, last: 1 });
  });

  it("never leaves the book", () => {
    expect(visiblePages(layout, 0, 100, 5)).toEqual({ first: 0, last: 2 });
    expect(visiblePages(layout, layout.total, 100, 0)).toEqual({ first: 2, last: 2 });
  });

  it("is empty when there are no pages", () => {
    expect(visiblePages(buildLayout([], 1), 0, 100, 2)).toEqual({ first: 0, last: -1 });
  });
});

describe("position", () => {
  const layout = buildLayout(SIZES, 1);
  const secondTop = layout.tops[1] ?? 0;

  it("is the page at the top of the screen and how far down it is, from 0 to 1000", () => {
    expect(positionAt(layout, 0)).toEqual({ page: 0, offset: 0 });
    expect(positionAt(layout, secondTop + 100)).toEqual({ page: 1, offset: 250 });
  });

  it("counts the gap above a page as its start", () => {
    expect(positionAt(layout, secondTop - 2)).toEqual({ page: 1, offset: 0 });
  });

  it("does not change with the zoom", () => {
    const zoomed = buildLayout(SIZES, 3);
    const position = { page: 1, offset: 250 };
    expect(positionAt(zoomed, scrollTopFor(zoomed, position))).toEqual(position);
  });

  it("goes back to the same place", () => {
    expect(scrollTopFor(layout, { page: 1, offset: 250 })).toBe(secondTop + 100);
    expect(scrollTopFor(layout, { page: 0, offset: 0 })).toBe(0);
  });

  it("clamps a position outside the book", () => {
    expect(scrollTopFor(layout, { page: 99, offset: 0 })).toBe((layout.tops[2] ?? 0) - PAGE_GAP);
    expect(scrollTopFor(layout, { page: -3, offset: 5000 })).toBe(PAGE_GAP + 200);
  });
});

describe("nextZoom", () => {
  it("walks the zoom steps", () => {
    expect(nextZoom(1, 1)).toBe(1.1);
    expect(nextZoom(1, -1)).toBe(0.9);
  });

  it("snaps a zoom between steps to the next one", () => {
    expect(nextZoom(1.05, 1)).toBe(1.1);
    expect(nextZoom(1.05, -1)).toBe(1);
  });

  it("stops at the ends", () => {
    expect(nextZoom(0.5, -1)).toBe(0.5);
    expect(nextZoom(4, 1)).toBe(4);
  });
});

describe("two pages side by side", () => {
  const page = { width: 100, height: 200 };
  const layout = buildLayout([page, page, { width: 80, height: 100 }, page, page, page], 1, true);

  it("leaves the first one alone, as a cover, and pairs the others", () => {
    expect(layout.rows.map(({ first, last }) => [first, last])).toEqual([[0, 0], [1, 2], [3, 4], [5, 5]]);
    expect(layout.width).toBe(200);
    expect(layout.total).toBe(4 * 200 + 5 * PAGE_GAP);
  });

  it("centres a page alone and makes a pair touch at the middle, like an open book", () => {
    expect(layout.lefts).toEqual([50, 0, 100, 0, 100, 50]);
    expect(layout.tops[1]).toBe(layout.tops[2]);
  });

  it("touches at the middle also with pages of different sizes", () => {
    const { lefts, widths, width } = buildLayout([page, { width: 60, height: 200 }, page], 1.5, true);
    expect((lefts[1] ?? 0) + (widths[1] ?? 0)).toBe(lefts[2]);
    expect(lefts[2]).toBe(width / 2);
  });

  it("draws both pages of every row on screen", () => {
    const top = layout.tops[3] ?? 0;
    expect(visiblePages(layout, top, 100, 0)).toEqual({ first: 3, last: 4 });
    expect(visiblePages(layout, top, 100, 1)).toEqual({ first: 1, last: 5 });
  });

  it("is at the left page, and only past the right one once the left one was all on screen", () => {
    const top = layout.tops[3] ?? 0;
    expect(positionAt(layout, top + 50)).toEqual({ page: 3, offset: 250 });
    expect(endAt(layout, top + 100)).toEqual({ page: 3, offset: 500 });
    // The gap after a row is the start of the next one, as with one page.
    expect(endAt(layout, top + 200)).toEqual({ page: 5, offset: 0 });
    // The right page is shorter: it still waits for the left one.
    expect(endAt(layout, (layout.tops[1] ?? 0) + 150)).toEqual({ page: 1, offset: 750 });
    const taller = buildLayout([page, page, { width: 100, height: 400 }], 1, true);
    expect(endAt(taller, (taller.tops[1] ?? 0) + 300)).toEqual({ page: 2, offset: 750 });
  });

  it("turns into a single row for turning pages", () => {
    const row = onlyRow(layout, 4);
    expect(row.total).toBe(200 + 2 * PAGE_GAP);
    expect([row.tops[3], row.tops[4], row.tops[1]]).toEqual([PAGE_GAP, PAGE_GAP, undefined]);
    expect(visiblePages(row, 0, 500, 2)).toEqual({ first: 3, last: 4 });
    expect(positionAt(row, 0)).toEqual({ page: 3, offset: 0 });
    expect(endAt(row, 500)).toEqual({ page: 4, offset: 1000 });
    expect(scrollTopFor(row, { page: 4, offset: 0 })).toBe(0);
    expect(onlyRow(layout, 0).width).toBe(100);
  });
});
