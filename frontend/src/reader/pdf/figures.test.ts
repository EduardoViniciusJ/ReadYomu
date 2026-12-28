import { describe, expect, it } from "vitest";
import type { ImageArea } from "./engine";
import { figuresOf } from "./figures";

describe("figuresOf", () => {
  const image = (x: number, y: number, w: number, h: number): ImageArea => [[x, y], [x, y + h], [x + w, y]];
  const rounded = (images: ImageArea[]) => figuresOf(images).map(({ x, y, w, h }) => [x, y, w, h].map((side) => Number(side.toFixed(3))));

  it("gives each picture", () => {
    expect(rounded([image(0.1, 0.1, 0.3, 0.2), image(0.1, 0.5, 0.3, 0.2)])).toEqual([[0.1, 0.1, 0.3, 0.2], [0.1, 0.5, 0.3, 0.2]]);
  });

  it("joins one that the PDF has in strips, in any order", () => {
    expect(rounded([image(0.1, 0.1, 0.5, 0.1), image(0.1, 0.3, 0.5, 0.1), image(0.1, 0.2, 0.5, 0.1)])).toEqual([[0.1, 0.1, 0.5, 0.3]]);
  });

  it("leaves out bullets, and a scanned page, which is all image", () => {
    expect(figuresOf([image(0.1, 0.1, 0.02, 0.02)])).toEqual([]);
    expect(figuresOf([image(0, 0, 1, 1)])).toEqual([]);
    expect(figuresOf(Array.from({ length: 10 }, (_, at) => image(0, at / 10, 1, 0.1)))).toEqual([]);
  });

  it("keeps the part inside the page of one that goes past it", () => {
    expect(rounded([image(-0.1, 0.2, 0.5, 0.3)])).toEqual([[0, 0.2, 0.4, 0.3]]);
  });
});
