import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { HighlightPlace } from "../../contracts";
import { rangeAt } from "../textMatch";
import { linesOf, movedIn, placeOf } from "./highlights";
import { LINE, pagesOf, stubLayout } from "./testPages";

let restore = () => {};
beforeEach(() => {
  restore = stubLayout();
});
afterEach(() => {
  restore();
  document.body.replaceChildren();
});

const layersOf = (...pages: string[][]) => Array.from(pagesOf(...pages).querySelectorAll<HTMLElement>("[data-text-ready]"));

/** From a text in one layer to a text in another. */
function between(from: HTMLElement, start: string, to: HTMLElement, end: string): Range {
  const range = document.createRange();
  const [first, last] = [from.textContent?.indexOf(start) ?? 0, (to.textContent?.indexOf(end) ?? 0) + end.length];
  const [a, b] = [rangeAt(from, first, first + 1), rangeAt(to, last - 1, last)];
  range.setStart(a.startContainer, a.startOffset);
  range.setEnd(b.endContainer, b.endOffset);
  return range;
}

describe("placeOf", () => {
  it("keeps the units of the page's text, the context and the rectangles", () => {
    const [layer] = layersOf(["Um coração 😀", "aberto no texto"]) as [HTMLElement];
    expect(placeOf([layer], between(layer, "coração", layer, "aberto"))).toEqual({
      segment: 0,
      offset: 0,
      anchor: { parts: [{ page: 0, start: 3, end: 19, rects: [expect.objectContaining({ y: 0 }), expect.objectContaining({ y: LINE / 800 })] }] },
      quote: "coração 😀 aberto",
      prefix: "Um ",
      suffix: " no texto",
    });
  });

  it("has one part per page, and skips a page without text", () => {
    const layers = layersOf(["um dois"], [], ["três quatro"]) as [HTMLElement, HTMLElement, HTMLElement];
    const place = placeOf(layers, between(layers[0], "dois", layers[2], "três"));
    expect(place).toMatchObject({ segment: 0, quote: "dois três", prefix: "um ", suffix: " quatro" });
    expect(place?.anchor).toMatchObject({ parts: [{ page: 0, start: 3, end: 7 }, { page: 2, start: 0, end: 4 }] });
  });

  it("has no place without text", () => {
    const [layer] = layersOf(["um  dois"]) as [HTMLElement];
    expect(placeOf([layer], rangeAt(layer, 2, 4))).toBeNull();
    expect(placeOf([], rangeAt(layer, 0, 2))).toBeNull();
  });
});

describe("linesOf", () => {
  const page = { left: 100, top: 50, width: 500, height: 1000 } as DOMRect;
  const box = (left: number, top: number, width: number, height = 10) =>
    ({ left: left + 100, top: top + 50, right: left + 100 + width, bottom: top + 50 + height }) as DOMRect;

  it("joins the runs of one line, as fractions of the page", () => {
    expect(linesOf([box(50, 100, 100), box(152, 98, 48, 12), box(50, 120, 25)], page)).toEqual([
      { x: 0.1, y: 0.098, w: 0.3, h: 0.012 },
      { x: 0.1, y: 0.12, w: 0.05, h: 0.01 },
    ]);
  });

  it("does not paint the blank between two columns", () => {
    expect(linesOf([box(50, 100, 100), box(250, 100, 100)], page)).toHaveLength(2);
  });

  it("keeps the lines of a text on its side apart, though they are as tall as each other", () => {
    const lines = linesOf([box(100, 100, 10, 200), box(100, 302, 10, 48), box(120, 100, 10, 150)], page);
    expect(lines).toEqual([{ x: 0.2, y: 0.1, w: 0.02, h: 0.25 }, { x: 0.24, y: 0.1, w: 0.02, h: 0.15 }]);
  });

  it("stays inside the page and drops what is out of it", () => {
    expect(linesOf([box(-5, 995, 1000), box(600, 100, 20)], page)).toEqual([{ x: 0, y: 0.995, w: 1, h: 0.005 }]);
  });
});

describe("movedIn", () => {
  const saved = (layer: HTMLElement) => placeOf([layer], between(layer, "coração", layer, "aberto")) as HighlightPlace;

  it("says nothing while the text is the same", () => {
    const [layer] = layersOf(["um coração aberto"]) as [HTMLElement];
    expect(movedIn(layer, saved(layer))).toBeNull();
  });

  it("finds the text in another place of the page", () => {
    const [before, after] = layersOf(["um coração aberto"], ["título", "um coração", "aberto"]) as [HTMLElement, HTMLElement];
    expect(movedIn(after, saved(before))).toMatchObject({ quote: "coração aberto", anchor: { parts: [{ start: 9, end: 22 }] } });
  });

  it("leaves it as it is when the text is not there", () => {
    const [before, after] = layersOf(["um coração aberto"], ["nada"]) as [HTMLElement, HTMLElement];
    expect(movedIn(after, saved(before))).toBeNull();
  });

  // Reading a scanned page again may miss a word where it is and find the same one elsewhere.
  describe("in a scanned page read again", () => {
    const scanned = (lines: string[]) => {
      const [layer] = layersOf(lines) as [HTMLElement];
      layer.setAttribute("data-ocr", "");
      return layer;
    };
    const LINES = ["título", "um coração aberto", "e nada mais"];
    const highlight = () => {
      const layer = scanned(LINES);
      return placeOf([layer], between(layer, "coração", layer, "aberto")) as HighlightPlace;
    };

    it("never goes to another place with the same text", () => {
      const place = highlight();
      const again = scanned(["título", "um coracao abarto", "e nada mais", "outra vez", "um coração aberto", "e nada mais"]);
      expect(movedIn(again, place)).toBeNull();
    });

    it("keeps the rectangles and the quote, and only follows the units of the text", () => {
      const place = highlight();
      const again = scanned(["o título", "um coração aberto", "e nada mais"]);
      const [part] = "parts" in place.anchor ? place.anchor.parts : [];
      const moved = movedIn(again, place);
      expect(moved).toEqual({ ...place, anchor: { parts: [{ ...part, start: (part?.start ?? 0) + 2, end: (part?.end ?? 0) + 2 }] } });
      expect(moved?.anchor).toMatchObject({ parts: [{ rects: part?.rects }] });
    });
  });
});
