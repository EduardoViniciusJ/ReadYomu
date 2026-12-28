import { describe, expect, it } from "vitest";
import type { PageRect } from "../../contracts";
import { contentOf, inkOf, type Pixels } from "./margins";

const [WIDTH, HEIGHT] = [200, 300];
type Box = [left: number, top: number, width: number, height: number];

/** A small drawing of a page, with a color for the paper and boxes of another over it. */
function page(paper: number, boxes: { box: Box; ink: number }[]): Pixels {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  const paint = ([left, top, width, height]: Box, gray: number) => {
    for (let y = top; y < top + height; y++)
      for (let x = left; x < left + width; x++) data.set([gray, gray, gray, 255], (y * WIDTH + x) * 4);
  };
  paint([0, 0, WIDTH, HEIGHT], paper);
  for (const { box, ink } of boxes) paint(box, ink);
  return { data, width: WIDTH, height: HEIGHT };
}

/** All of the box and little more than it: cutting a letter is worse than leaving some blank. */
function expectAround(found: PageRect | null, [left, top, width, height]: Box) {
  expect(found).not.toBeNull();
  const { x, y, w, h } = found as PageRect;
  const sides = [x * WIDTH, y * HEIGHT, (x + w) * WIDTH, (y + h) * HEIGHT];
  const [atLeft = 0, atTop = 0, atRight = 0, atBottom = 0] = sides;
  expect(atLeft).toBeLessThanOrEqual(left);
  expect(atLeft).toBeGreaterThan(left - 8);
  expect(atTop).toBeLessThanOrEqual(top);
  expect(atTop).toBeGreaterThan(top - 8);
  expect(atRight).toBeGreaterThanOrEqual(left + width);
  expect(atRight).toBeLessThan(left + width + 8);
  expect(atBottom).toBeGreaterThanOrEqual(top + height);
  expect(atBottom).toBeLessThan(top + height + 8);
}

const TEXT: Box = [40, 50, 110, 180];

describe("inkOf", () => {
  it("finds the text in the middle of the paper", () => {
    expectAround(inkOf(page(255, [{ box: TEXT, ink: 0 }])), TEXT);
  });

  it("finds nothing in a blank page, also when the paper is not white", () => {
    expect(inkOf(page(255, []))).toBeNull();
    expect(inkOf(page(226, []))).toBeNull();
  });

  it("knows the ink from the paper in a dark page", () => {
    expectAround(inkOf(page(20, [{ box: TEXT, ink: 230 }])), TEXT);
  });

  it("does not count the specks of a scanner", () => {
    const specks = [[3, 4, 1, 1], [190, 20, 1, 1], [8, 290, 1, 1], [195, 280, 1, 1]] as Box[];
    expectAround(inkOf(page(255, [{ box: TEXT, ink: 0 }, ...specks.map((box) => ({ box, ink: 0 }))])), TEXT);
  });

  it("does not count what is almost the color of the paper", () => {
    expectAround(inkOf(page(250, [{ box: [0, 0, 30, HEIGHT], ink: 240 }, { box: TEXT, ink: 0 }])), TEXT);
  });

  it("keeps the number at the bottom of the page", () => {
    const found = inkOf(page(255, [{ box: TEXT, ink: 0 }, { box: [95, 270, 5, 6], ink: 0 }]));
    expectAround(found, [40, 50, 110, 226]);
  });

  it("stays inside the page when it is printed to the edges", () => {
    const found = inkOf(page(255, [{ box: [0, 0, WIDTH, 120], ink: 0 }]));
    expect([found?.x, found?.y, found?.w]).toEqual([0, 0, 1]);
    expect(found?.h).toBeGreaterThanOrEqual(120 / HEIGHT);
    expect(found?.h).toBeLessThan(128 / HEIGHT);
  });
});

function expectRect(found: PageRect | undefined, wanted: PageRect) {
  for (const side of ["x", "y", "w", "h"] as const) expect(found?.[side], side).toBeCloseTo(wanted[side], 6);
}

describe("contentOf", () => {
  const right = { x: 0.2, y: 0.1, w: 0.7, h: 0.8 };
  const left = { x: 0.1, y: 0.1, w: 0.7, h: 0.8 };
  const book = (count: number) => Array.from({ length: count }, (_, at) => ({ page: at, ink: at % 2 === 0 ? right : left }));

  it("keeps the mirrored margins of a book apart", () => {
    const found = contentOf(book(10));
    expectRect(found?.odd, right);
    expectRect(found?.even, left);
  });

  it("takes all of the text of pages that differ a little", () => {
    const short = { x: 0.25, y: 0.15, w: 0.5, h: 0.3 };
    const found = contentOf([...book(6), { page: 6, ink: short }, { page: 8, ink: short }]);
    expectRect(found?.odd, right);
  });

  it("is not opened up by one page printed to the edges", () => {
    const found = contentOf([...book(20), { page: 20, ink: { x: 0, y: 0, w: 1, h: 1 } }]);
    expectRect(found?.odd, right);
  });

  it("passes over blank pages, and gives nothing when all of them are", () => {
    expectRect(contentOf([...book(4), { page: 4, ink: null }])?.odd, right);
    expect(contentOf([{ page: 0, ink: null }, { page: 1, ink: null }])).toBeNull();
    expect(contentOf([])).toBeNull();
  });

  it("uses the pages of one side for the other when it has none", () => {
    const found = contentOf([{ page: 0, ink: right }]);
    expectRect(found?.odd, right);
    expectRect(found?.even, right);
  });
});
