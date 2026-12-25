import { expect, it, vi } from "vitest";
import { areasOf, copyImages } from "./darkImages";

it("copies the whole rectangle of each image, and nothing else of the page", () => {
  const context = { beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), clip: vi.fn(), drawImage: vi.fn() };
  const copy = { width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement;
  const page = { width: 1000, height: 800 } as HTMLCanvasElement;
  // As pdf.js gives them: a corner, the one below it and the one at its right.
  copyImages(page, copy, areasOf([0.1, 0.25, 0.1, 0.5, 0.6, 0.25]));
  expect([copy.width, copy.height]).toEqual([1000, 800]);
  expect([...context.moveTo.mock.calls, ...context.lineTo.mock.calls].map((point) => point.map(Math.round))).toEqual([
    [100, 200],
    [100, 400],
    [600, 400],
    [600, 200],
  ]);
  expect(context.clip).toHaveBeenCalledBefore(context.drawImage);
  expect(context.drawImage).toHaveBeenCalledExactlyOnceWith(page, 0, 0);
});

it("has nothing to copy in a page without images", () => {
  expect([areasOf(null), areasOf([])]).toEqual([[], []]);
});
