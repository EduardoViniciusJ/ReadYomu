import { describe, expect, it } from "vitest";
import type { PageTheme } from "../../contracts";
import { DEFAULT_READING_SETTINGS } from "../../dev/sampleBackend";
import { bookStyle, PAGE_COLORS } from "./bookStyle";
import { epubPlaces } from "./places";

describe("bookStyle", () => {
  it("applies the chosen text settings", () => {
    const css = bookStyle({ ...DEFAULT_READING_SETTINGS, font: "sans", fontSize: 24, lineSpacing: 180 });
    expect(css).toContain("font-size: 24px !important");
    expect(css).toContain("line-height: 1.8 !important");
    expect(css).toContain("system-ui");
  });

  it("keeps the book's own colors only on white paper", () => {
    const recolored = (pageTheme: PageTheme) => /body \* \{ color/.test(bookStyle({ ...DEFAULT_READING_SETTINGS, pageTheme }));
    expect(["light", "sepia", "dark"].map((theme) => recolored(theme as PageTheme))).toEqual([false, true, true]);
  });

  it("is readable in every page color (WCAG AA)", () => {
    for (const { background, text, link } of Object.values(PAGE_COLORS)) {
      expect(contrast(background, text)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(background, link)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("epubPlaces", () => {
  it("counts the spine entries foliate leaves out, as Rust does", () => {
    const items = new Set(["a", "c"]);
    const resources = {
      items,
      spine: [{ idref: "a" }, { idref: "missing" }, { idref: null }, { idref: "c" }],
      getItemByID(id: string) {
        return this.items.has(id) ? {} : undefined;
      },
    };
    const places = epubPlaces(resources);
    expect(places.locate({ index: 1, offset: 7 })).toEqual({ segment: 2, offset: 7 });
    expect(places.find({ segment: 2, offset: 7 })).toEqual({ index: 1, offset: 7 });
    expect(places.find({ segment: 1, offset: 7 })).toEqual({ index: 0, offset: 0 });
  });
});

function contrast(a: string, b: string): number {
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
