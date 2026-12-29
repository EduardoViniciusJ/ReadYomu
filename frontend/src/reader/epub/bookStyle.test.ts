import { describe, expect, it } from "vitest";
import type { PageTheme } from "../../contracts";
import { DEFAULT_READING_SETTINGS } from "../../dev/sampleBackend";
import { bookStyle } from "./bookStyle";
import { contrast, pageColors } from "./pageColors";
import { epubPlaces } from "./places";

describe("bookStyle", () => {
  it("applies the chosen text settings", () => {
    const css = bookStyle({ ...DEFAULT_READING_SETTINGS, font: "sans", fontSize: 24, lineSpacing: 180 });
    expect(css).toContain("font-size: 24px !important");
    expect(css).toContain("line-height: 1.8 !important");
    expect(css).toContain("system-ui");
  });

  it("brings the app's fonts by a whole address, which a blob: page needs", () => {
    const css = bookStyle(DEFAULT_READING_SETTINGS);
    const files = [...css.matchAll(/src: url\("([^"]+)"\)/g)].map(([, url = ""]) => url);
    expect(files).toHaveLength(6);
    for (const url of files) expect(url.startsWith(`${location.origin}/`), url).toBe(true);
    expect(css).toContain('font-family: "ReadYomu Serif", Georgia');
    expect(bookStyle({ ...DEFAULT_READING_SETTINGS, font: "sans" })).toContain('font-family: "ReadYomu Sans", system-ui');
  });

  it("keeps the book's own colors only on white paper", () => {
    const recolored = (pageTheme: PageTheme) => /body \* \{ color/.test(bookStyle({ ...DEFAULT_READING_SETTINGS, pageTheme }));
    expect(["light", "sepia", "dark", "custom"].map((theme) => recolored(theme as PageTheme))).toEqual([false, true, true, true]);
    expect(["gray", "contrast"].map((theme) => recolored(theme as PageTheme))).toEqual([true, true]);
  });

  it("sets the weight of the text, and leaves the letters of the book alone when asked", () => {
    expect(bookStyle({ ...DEFAULT_READING_SETTINGS, fontWeight: 550 })).toContain("font-weight: 550 !important");
    const own = bookStyle({ ...DEFAULT_READING_SETTINGS, font: "book", fontWeight: 550 }).replace(/@font-face \{[^}]*\}/g, "");
    expect(own).not.toContain("font-family");
    expect(own).not.toContain("font-weight");
    expect(own).toContain("font-size");
  });

  it("keeps both ends of a chapter clear of the bars that show over it, and the sides as chosen", () => {
    const paddingOf = (pageMargin: number) => /padding: ([^!]+) !important/.exec(bookStyle({ ...DEFAULT_READING_SETTINGS, textFlow: "scroll", pageMargin }, true))?.[1];
    expect(paddingOf(0)).toBe("56px 0px");
    expect(paddingOf(48)).toBe("56px 48px");
    expect(paddingOf(120)).toBe("120px 120px");
  });

  it("puts the margin inside the page only when scrolling", () => {
    const paddingOf = (textFlow: "pages" | "scroll") => /padding: (\d+)px/.exec(bookStyle({ ...DEFAULT_READING_SETTINGS, textFlow, pageMargin: 72 }))?.[1];
    expect([paddingOf("pages"), paddingOf("scroll")]).toEqual([undefined, "72"]);
  });

  it("is readable in every page color (WCAG AA); contrast.test.ts checks the highlights of the themes", () => {
    for (const pageTheme of ["light", "sepia", "gray", "dark", "contrast", "custom"] as const) {
      const { background, text, link } = pageColors({ ...DEFAULT_READING_SETTINGS, pageTheme });
      expect(contrast(background, text), pageTheme).toBeGreaterThanOrEqual(4.5);
      expect(contrast(background, link), pageTheme).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("paints a custom page with text that reads on it", () => {
    const css = bookStyle({ ...DEFAULT_READING_SETTINGS, pageTheme: "custom", customColor: "#1e2a3b" });
    expect(css).toContain("background: #1e2a3b !important");
    expect(css).toContain("color-scheme: dark");
    expect(css).toContain("color: #F4F4F5 !important");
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

it("underlines the sentence in the balloon with the translation", () => {
  expect(bookStyle(DEFAULT_READING_SETTINGS)).toMatch(/::highlight\(translated\) \{ text-decoration: underline/);
});
