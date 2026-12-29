import { describe, expect, it } from "vitest";
import type { PageTheme } from "../../contracts";
import { DEFAULT_READING_SETTINGS } from "../../dev/sampleBackend";
import { contrast, customPage, guideColor, highlighted, measure, MIN_CONTRAST, pageColors, PRESET_COLORS, readable } from "./pageColors";

const hex = (value: number) => value.toString(16).padStart(2, "0");

describe("page colors", () => {
  it("measures contrast as WCAG does", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21);
    expect(contrast("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
    expect(contrast("#123456", "#123456")).toBe(1);
  });

  it("picks dark text on a light color and light text on a dark one", () => {
    expect(customPage("#fbf6ea")).toMatchObject({ text: "#1A1A1A", dark: false });
    expect(customPage("#1e2a3b")).toMatchObject({ text: "#F4F4F5", dark: true });
  });

  it("keeps the text readable on every color, and nearly always under the highlights too", () => {
    const scores = [];
    for (let red = 0; red < 256; red += 25)
      for (let green = 0; green < 256; green += 25)
        for (let blue = 0; blue < 256; blue += 25) scores.push(measure(customPage(`#${hex(red)}${hex(green)}${hex(blue)}`)));
    expect(Math.min(...scores.map(({ page }) => page))).toBeGreaterThanOrEqual(MIN_CONTRAST);
    // Measured: 107 of 1,331, strong mid colors such as #e10096, where the weakest is 3.86.
    expect(scores.filter(({ under }) => under < MIN_CONTRAST).length / scores.length).toBeLessThan(0.1);
    expect(Math.min(...scores.map(({ under }) => under))).toBeGreaterThan(3.8);
  }, 20_000);

  it("keeps the ready-made colors readable with the softer text", () => {
    for (const color of PRESET_COLORS) {
      const page = customPage(color);
      expect(readable(page), color).toBe(true);
      expect(["#1A1A1A", "#F4F4F5"], color).toContain(page.text);
    }
  });

  it("mixes a highlight as styles.css draws it", () => {
    const light = { background: "#ffffff", text: "#000000", link: "#000000", dark: false, highlightOpacity: 0.5, highlightBlend: "multiply" } as const;
    expect(highlighted(light, "#ff0000", "#ffffff")).toBe("#ff8080");
    expect(highlighted({ ...light, background: "#000000", highlightBlend: "normal" }, "#ffffff", "#000000")).toBe("#808080");
  });

  it("uses the custom color only when it is chosen", () => {
    const settings = { ...DEFAULT_READING_SETTINGS, customColor: "#1e2a3b" };
    expect(pageColors(settings).background).toBe("#FFFFFF");
    expect(pageColors({ ...settings, pageTheme: "custom" }).background).toBe("#1e2a3b");
  });
});

const THEMES: PageTheme[] = ["light", "sepia", "gray", "dark", "contrast"];
const PAGES = [
  ...THEMES.map((pageTheme) => [pageTheme, pageColors({ ...DEFAULT_READING_SETTINGS, pageTheme })] as const),
  ...PRESET_COLORS.map((color) => [color, customPage(color)] as const),
];

describe.each(PAGES)("on the %s page", (_name, page) => {
  it("the guide letter is red and reads at 4.5:1 or more", () => {
    const color = guideColor(page);
    const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
    expect(red - Math.max(green, blue), color).toBeGreaterThan(60);
    expect(contrast(color, page.background), color).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });
});

it("on any color picked by hand, the guide letter still reads well", () => {
  for (const background of ["#e10096", "#7f7f7f", "#808000", "#ff0000", "#00a0a0", "#ff8000"]) {
    const color = guideColor(customPage(background));
    expect(contrast(color, background), `${color} on ${background}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
  }
});
