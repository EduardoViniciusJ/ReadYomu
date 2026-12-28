import { describe, expect, it } from "vitest";
import type { ReadingSettings } from "../contracts";
import { bookLength, bookScale, savedZoom } from "./bookScale";

const settings = {
  font: "serif",
  fontSize: 18,
  lineSpacing: 160,
  columnWidth: 680,
  pageMargin: 48,
  sidePanelWidth: 360,
  pdfFit: "zoom",
  pdfZoom: 100,
} as ReadingSettings;

describe("the book at another size of the interface", () => {
  it("is drawn as saved at 100%", () => {
    expect(bookScale(settings, 100)).toEqual(settings);
  });

  it.each([90, 110, 125, 150])("keeps its size on the screen at %i%%", (percent) => {
    const drawn = bookScale(settings, percent);
    const zoom = percent / 100;
    expect(drawn.fontSize * zoom).toBeCloseTo(18);
    expect(drawn.columnWidth * zoom).toBeCloseTo(680);
    expect(drawn.pageMargin * zoom).toBeCloseTo(48);
    expect(drawn.pdfZoom * zoom).toBeCloseTo(100);
  });

  it("leaves alone what is not a measure of the book", () => {
    const drawn = bookScale(settings, 150);
    // The side panel is part of the interface; the line spacing is relative.
    expect(drawn.sidePanelWidth).toBe(360);
    expect(drawn.lineSpacing).toBe(160);
    expect(drawn.font).toBe("serif");
    expect(settings.fontSize).toBe(18);
  });

  it("divides a length over the book, such as the ruler", () => {
    expect(bookLength(48, 150)).toBeCloseTo(32);
  });

  it("saves the zoom the user sees, not the one that is drawn", () => {
    // 100% asked at 150% is drawn at two thirds; zooming from there saves it back.
    expect(savedZoom(bookScale(settings, 150).pdfZoom / 100, 150)).toBe(100);
    expect(savedZoom(1, 125)).toBe(125);
  });
});
