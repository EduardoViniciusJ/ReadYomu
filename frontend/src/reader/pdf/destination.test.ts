import { describe, expect, it } from "vitest";
import { type PageFrame, placeInPage } from "./destination";
import { piecesOf, PLAIN_VIEW, spotOf } from "./pieces";

/** A sheet of two pages, whose points go up from the bottom left corner. */
const sheet: PageFrame = { width: 1000, height: 500, convertToViewportPoint: (x, y) => [x, 500 - y] };
/** The same, which the file itself turns a quarter clockwise. */
const turned: PageFrame = { width: 500, height: 1000, convertToViewportPoint: (x, y) => [y, x] };

const splitSheet = piecesOf([{ width: 1000, height: 500 }], { ...PLAIN_VIEW, splitPages: true });
const halfOf = (name: string, numbers: unknown[]) => spotOf(splitSheet, { page: 0, ...placeInPage(name, numbers, sheet) }).piece;

describe("placeInPage", () => {
  it("tells how far down the page it is, as before", () => {
    expect(placeInPage("XYZ", [null, 400, 0], sheet)).toEqual({ offset: 200 });
    expect(placeInPage("FitH", [250], sheet)).toEqual({ offset: 500 });
    expect(placeInPage("Fit", [], sheet)).toEqual({ offset: 0 });
    expect(placeInPage("XYZ", [null, 900, null], sheet)).toEqual({ offset: 0 });
  });

  it("goes to the half of the sheet it points to", () => {
    expect(halfOf("XYZ", [700, 400, 0])).toBe(1);
    expect(halfOf("XYZ", [100, 400, 0])).toBe(0);
    // Without a height, still to that half.
    expect(halfOf("XYZ", [700, null, null])).toBe(1);
    expect(halfOf("FitV", [700])).toBe(1);
    expect(halfOf("FitR", [600, 100, 900, 400])).toBe(1);
  });

  it("takes the very start of the right page as the right page", () => {
    expect(halfOf("XYZ", [500, 500, 0])).toBe(1);
  });

  it("goes to the first half when it does not say which", () => {
    expect(halfOf("XYZ", [null, 400, 0])).toBe(0);
    expect(halfOf("FitH", [400])).toBe(0);
  });

  it("is at the top of a page the user turned, in the half it points to", () => {
    const top = placeInPage("XYZ", [700, 500, 0], sheet);
    for (const turn of [90, 180, 270] as const) expect(spotOf(piecesOf([{ width: 1000, height: 500 }], { ...PLAIN_VIEW, turn }), { page: 0, ...top })).toEqual({ piece: 0, down: 0 });
    const split = piecesOf([{ width: 1000, height: 500 }], { ...PLAIN_VIEW, splitPages: true, turn: 180 });
    // Upside down, what was on the right is on the left.
    expect(spotOf(split, { page: 0, ...top })).toEqual({ piece: 0, down: 0 });
    expect(spotOf(split, { page: 0, ...placeInPage("XYZ", [100, 500, 0], sheet) })).toEqual({ piece: 1, down: 0 });
  });

  it("keeps the height next to how far across", () => {
    const { offset, x } = placeInPage("XYZ", [700, 400, 0], sheet);
    expect(offset).toBe(200);
    expect(Math.abs((x ?? 0) - 700)).toBeLessThanOrEqual(2);
  });

  it("follows a page the file turns", () => {
    const { offset, x } = placeInPage("XYZ", [700, 400, 0], turned);
    expect(Math.abs(offset - 700)).toBeLessThanOrEqual(2);
    expect(x).toBe(800);
  });
});
