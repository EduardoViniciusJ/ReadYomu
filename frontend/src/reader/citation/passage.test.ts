import { describe, expect, it } from "vitest";
import type { BookSelection } from "../types";
import { passageOf } from "./passage";

describe("a passage of a PDF", () => {
  it("ends on the sheet of its last character, not on one it only touches", () => {
    const part = (page: number, start: number, end: number) => ({ page, start, end, rects: [] });
    const selection = {
      text: "a",
      place: { segment: 2, offset: 0, anchor: { parts: [part(2, 5, 9), part(3, 0, 0)] } },
    } as unknown as BookSelection;
    expect(passageOf("pdf", selection)?.sheets).toEqual([3, 3]);
    expect(passageOf("pdf", selection)?.to).toEqual({ segment: 2, offset: 9 });
  });
});
