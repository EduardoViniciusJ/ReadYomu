import { describe, expect, it } from "vitest";
import { DEFAULT_READING_SETTINGS } from "../../dev/sampleBackend";
import { contrast, customPage, highlighted, measure, MIN_CONTRAST, pageColors, PRESET_COLORS, readable } from "./pageColors";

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
