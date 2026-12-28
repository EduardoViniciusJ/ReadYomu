import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("a page the PDF itself has turned", () => {
  // pdf.js lays the text out upright and expects the page's CSS to turn it: without these
  // rules, the text to select is far from the one drawn. jsdom cannot measure it.
  it("has its text turned along with the drawing", () => {
    const css = readFileSync("src/reader/pdf/pdf.css", "utf8");
    for (const [turn, move] of [["90", "translateY(-100%)"], ["180", "translate(-100%, -100%)"], ["270", "translateX(-100%)"]])
      expect(css).toContain(`.pdf-text-layer[data-main-rotation="${turn}"] {\n  transform: rotate(${turn}deg) ${move};`);
  });
});
