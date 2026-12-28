import { describe, expect, it } from "vitest";
import { clearOfBars, columnLayout } from "./columns";

describe("columnLayout", () => {
  it("keeps one column as wide as chosen, or as the view", () => {
    expect(columnLayout("one", 680, 1800)).toEqual({ count: 1, inlineSize: 680, gap: "0%", textWidth: 680 });
    expect(columnLayout("one", 680, 500).textWidth).toBe(500);
  });

  it("makes two columns even in a narrow view, each at most the chosen width", () => {
    const wide = columnLayout("two", 680, 1800);
    expect(wide).toMatchObject({ count: 2, inlineSize: 680, gap: "4%" });
    expect(wide.textWidth).toBeCloseTo(2 * 680 - 72);
    const narrow = columnLayout("two", 680, 800);
    expect(narrow).toMatchObject({ count: 2, inlineSize: 400 });
    expect(narrow.textWidth).toBeCloseTo(800 - 32);
  });

  it("makes two columns in auto only when each keeps most of the chosen width", () => {
    expect(columnLayout("auto", 680, 1019).count).toBe(1);
    expect(columnLayout("auto", 680, 1020).count).toBe(2);
    expect(columnLayout("auto", 560, 840).count).toBe(2);
    expect(columnLayout("auto", 840, 1184).count).toBe(1);
  });

  it("never asks foliate for a column of no width", () => {
    expect(columnLayout("two", 680, 0).inlineSize).toBe(1);
  });
});

it("keeps the text clear of the bars, and a larger margin as chosen", () => {
  expect([0, 48, 56, 120].map(clearOfBars)).toEqual([56, 56, 56, 120]);
});
