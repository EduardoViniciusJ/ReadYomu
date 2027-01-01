import { describe, expect, it } from "vitest";
import type { OcrPage } from "../../contracts";
import { fitSingles, ocrTextContent, type OcrTextItem, type OcrViewport } from "./ocrText";

const word = (text: string, x: number, y: number, w: number, space: boolean) => ({ text, space, x, y, w, h: 20 });

/** 1000 x 2000 pixels of a page of 500 x 1000 points. */
const PAGE: OcrPage = {
  width: 1000,
  height: 2000,
  angle: 0,
  lines: [
    [word("Uma", 100, 200, 60, true), word("noite", 180, 200, 100, false)],
    [word("destas", 100, 240, 120, false)],
  ],
};

/** Zoom 2, so 1000 x 2000 pixels on screen, with the origin of the PDF at (10, 20). */
const UPRIGHT: OcrViewport = { width: 1000, height: 2000, convertToPdfPoint: (x, y) => [10 + x / 2, 20 + (2000 - y) / 2] };

const near = (value: number) => expect.closeTo(value, 6) as number;
/** Where the line of the text starts. The letters go down a little below it. */
const start = ({ transform }: OcrTextItem) => transform.slice(4);

describe("ocrTextContent", () => {
  it("has the words, their spaces and the ends of the lines", () => {
    const { items } = ocrTextContent(PAGE, UPRIGHT);
    expect(items.map(({ str, hasEOL }) => [str, hasEOL])).toEqual([["Uma", false], [" ", false], ["noite", true], ["destas", true]]);
  });

  it("puts each word where it is in the page, in the units of the PDF", () => {
    const { items } = ocrTextContent(PAGE, UPRIGHT);
    expect(items.map(({ width }) => width)).toEqual([near(30), near(10), near(50), near(60)]);
    const [first, space, second] = items as [OcrTextItem, OcrTextItem, OcrTextItem];
    // As tall as the line, and upright.
    expect(first.transform.slice(0, 4)).toEqual([near(10), near(0), near(0), near(10)]);
    expect(first.height).toBeCloseTo(10);
    expect(start(first)[0]).toBeCloseTo(60);
    expect(start(space)[0]).toBeCloseTo(90);
    expect(start(second)[0]).toBeCloseTo(100);
    // The box goes from 920 down to 910.
    expect(start(first)[1]).toBeGreaterThan(910);
    expect(start(first)[1]).toBeLessThan(920);
  });

  it("does not depend on the zoom", () => {
    const small: OcrViewport = { width: 250, height: 500, convertToPdfPoint: (x, y) => [10 + x * 2, 20 + (500 - y) * 2] };
    const [large, zoomed] = [UPRIGHT, small].map((viewport) => ocrTextContent(PAGE, viewport).items);
    expect(zoomed).toHaveLength(4);
    for (const [at, item] of (zoomed ?? []).entries()) {
      expect(item.transform).toEqual(large?.[at]?.transform.map(near));
      expect(item.width).toBeCloseTo(large?.[at]?.width ?? 0);
    }
  });

  it("follows the lines of a tilted page", () => {
    const [item] = ocrTextContent({ ...PAGE, angle: 30 }, UPRIGHT).items as [OcrTextItem];
    // To the right and down on screen is a negative angle in the PDF.
    const [a, b, c, d] = item.transform as [number, number, number, number];
    expect((Math.atan2(b, a) * 180) / Math.PI).toBeCloseTo(-30);
    expect([c, d]).toEqual([near(-b), near(a)]);
    expect(item.width).toBeCloseTo(30);
  });

  it("knows a page that the PDF itself says is turned", () => {
    // Turned 90 degrees to the right: to the right on screen is up in the PDF.
    const turned: OcrViewport = { width: 1000, height: 2000, convertToPdfPoint: (x, y) => [y / 2, x / 2] };
    const [item] = ocrTextContent(PAGE, turned).items as [OcrTextItem];
    const [a, b] = item.transform as [number, number];
    expect((Math.atan2(b, a) * 180) / Math.PI).toBeCloseTo(90);
    expect(start(item)[1]).toBeCloseTo(50);
  });

  it("has a style for the font of its items", () => {
    const { items, styles } = ocrTextContent(PAGE, UPRIGHT);
    expect(items.length).toBeGreaterThan(0);
    for (const { fontName } of items) expect(styles[fontName]).toMatchObject({ vertical: false });
  });

  it("is empty for a page where nothing was found", () => {
    expect(ocrTextContent({ ...PAGE, lines: [] }, UPRIGHT).items).toEqual([]);
  });
});

describe("fitSingles", () => {
  it("makes a space as wide as the gap, which pdf.js does only for longer texts", () => {
    const { items } = ocrTextContent(PAGE, UPRIGHT);
    const spans = items.map(({ str }) => Object.assign(document.createElement("span"), { textContent: str }));
    // In this font, every character is a quarter as wide as it is tall: 2.5 of 10.
    fitSingles(spans, items, (text, size) => (text.length * size) / 4);
    expect(spans.map((span) => span.style.getPropertyValue("--scale-x"))).toEqual(["", "4", "", ""]);
  });

  it("leaves alone what has no width", () => {
    const spans = [document.createElement("span")];
    fitSingles(spans, [{ ...(ocrTextContent(PAGE, UPRIGHT).items[1] as OcrTextItem) }], () => 0);
    expect(spans[0]?.style.getPropertyValue("--scale-x")).toBe("");
  });
});
