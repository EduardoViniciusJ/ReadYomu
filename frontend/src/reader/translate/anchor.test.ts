import { describe, expect, it } from "vitest";
import { boxAround, clearOf } from "./anchor";

const box = ({ left, top, right, bottom }: DOMRect) => [left, top, right, bottom];

it("puts a box around the lines of a selection", () => {
  expect(box(boxAround([new DOMRect(200, 100, 300, 20), new DOMRect(50, 120, 450, 20), new DOMRect(50, 140, 80, 20)]))).toEqual([50, 100, 500, 160]);
});

describe("clearOf", () => {
  const text = new DOMRect(50, 300, 400, 40);

  it("keeps the text and the menu clear, wherever the menu went", () => {
    expect(box(clearOf(text, new DOMRect(100, 348, 300, 60), 800))).toEqual([50, 300, 450, 408]);
    // No room under the text: the menu is over it.
    expect(box(clearOf(new DOMRect(50, 700, 400, 40), new DOMRect(100, 632, 300, 60), 800))).toEqual([50, 632, 450, 740]);
  });

  it("does not count a menu that is not in its place yet", () => {
    expect(box(clearOf(text, new DOMRect(0, -200, 300, 60), 800))).toEqual(box(text));
    expect(box(clearOf(text, null, 800))).toEqual(box(text));
  });

  it("needs room for more than the controls of the balloon", () => {
    const menu = new DOMRect(100, 600, 300, 60);
    expect(box(clearOf(new DOMRect(50, 150, 400, 440), menu, 800))).toEqual(box(menu));
  });

  it("covers the text, but never the menu, when nothing is left beside them", () => {
    const menu = new DOMRect(100, 500, 300, 60);
    expect(box(clearOf(new DOMRect(50, 20, 400, 700), menu, 800))).toEqual(box(menu));
    const end = new DOMRect(50, 700, 200, 20);
    expect(box(clearOf(new DOMRect(50, 20, 400, 700), null, 800, end))).toEqual(box(end));
  });
});
