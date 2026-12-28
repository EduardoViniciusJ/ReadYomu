import { describe, expect, it } from "vitest";
import { samplePages } from "./margins";
import { PLAIN_VIEW } from "./pieces";
import { turnAll, turnOf, turnPage } from "./turns";

describe("turning", () => {
  it("turns one page and leaves the others, in the order Rust wants", () => {
    const view = turnPage(turnPage(PLAIN_VIEW, 7, 90), 2, -90);
    expect(view.pageTurns).toEqual([{ page: 2, turn: 270 }, { page: 7, turn: 90 }]);
    expect([2, 3, 7].map((page) => turnOf(view, page))).toEqual([270, 0, 90]);
  });

  it("forgets the turn of a page that is again like the others", () => {
    expect(turnPage(turnPage(PLAIN_VIEW, 3, 90), 3, -90)).toEqual(PLAIN_VIEW);
    const all = turnAll(PLAIN_VIEW, 0, 90);
    // Upright among turned ones is a turn of its own.
    expect(turnPage(all, 3, -90).pageTurns).toEqual([{ page: 3, turn: 0 }]);
  });

  it("turns all of them from the one on screen", () => {
    const view = turnPage(PLAIN_VIEW, 3, 90);
    expect(turnAll(view, 3, 90)).toEqual({ ...PLAIN_VIEW, turn: 180 });
    expect(turnAll(view, 0, -90)).toEqual({ ...PLAIN_VIEW, turn: 270 });
  });
});

describe("samplePages", () => {
  it("takes as many odd pages as even ones, over the whole book", () => {
    const pages = samplePages(500);
    expect(pages).toHaveLength(20);
    expect(pages.filter((page) => page % 2 === 0)).toHaveLength(10);
    expect(Math.min(...pages)).toBeLessThan(50);
    expect(Math.max(...pages)).toBeGreaterThan(450);
    expect(new Set(pages).size).toBe(20);
  });

  it("takes all the pages of a short one", () => {
    expect(samplePages(5)).toEqual([0, 1, 2, 3, 4]);
    expect(samplePages(1)).toEqual([0]);
    expect(samplePages(0)).toEqual([]);
  });
});
