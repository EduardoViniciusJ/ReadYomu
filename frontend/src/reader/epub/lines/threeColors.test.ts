import { describe, expect, it } from "vitest";
import type { PageTheme } from "../../../contracts";
import { DEFAULT_READING_SETTINGS } from "../../../dev/sampleBackend";
import { contrast, customPage, MIN_CONTRAST, pageColors, PRESET_COLORS } from "../pageColors";
import type { Box } from "./boxes";
import { threeColors, trioSteps } from "./threeColors";

/** A line of three words, each 10 wide and 20 tall. */
const line = (top: number, left = 0): Box[] => [0, 10, 20].map((at) => ({ left: left + at, right: left + at + 10, top, bottom: top + 20 }));

describe("trioSteps", () => {
  it("keeps each whole line in one color: first, second, third and first again", () => {
    expect(trioSteps([...line(0), ...line(30), ...line(60), ...line(90)], 0)).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 0, 0, 0]);
  });

  it("goes on from the lines that came before", () => {
    expect(trioSteps([...line(0), ...line(30)], 2)).toEqual([2, 2, 2, 0, 0, 0]);
    expect(trioSteps(line(0), 7)).toEqual([1, 1, 1]);
  });

  it("starts another line in the next column, even higher on the page", () => {
    expect(trioSteps([...line(300), ...line(0, 500)], 0)).toEqual([0, 0, 0, 1, 1, 1]);
  });

  it("has nothing to color without words", () => {
    expect(trioSteps([], 5)).toEqual([]);
  });
});

const THEMES: PageTheme[] = ["light", "sepia", "gray", "dark", "contrast"];
const PAGES = [
  ...THEMES.map((pageTheme) => [pageTheme, pageColors({ ...DEFAULT_READING_SETTINGS, pageTheme })] as const),
  ...[...PRESET_COLORS, "#e10096", "#7f7f7f", "#808000", "#ff0000", "#00a0a0"].map((color) => [color, customPage(color)] as const),
];

describe("the three colors on the page", () => {
  it.each(PAGES)("read at 4.5:1 or more on the %s one, whatever the user picked", (_name, page) => {
    for (const lineTrio of [DEFAULT_READING_SETTINGS.lineTrio, ["#ffff00", "#ffffff", "#000000"], [page.background, "#ff0000", "#7f7f7f"]] as const) {
      const colors = threeColors.colors(page, { ...DEFAULT_READING_SETTINGS, lineTrio });
      expect(colors).toHaveLength(3);
      for (const color of colors) expect(contrast(color, page.background), color).toBeGreaterThanOrEqual(MIN_CONTRAST);
    }
  });

  it("are exactly the ones the user picked where they read well", () => {
    const { lineTrio } = DEFAULT_READING_SETTINGS;
    expect(threeColors.colors(pageColors(DEFAULT_READING_SETTINGS), DEFAULT_READING_SETTINGS)).toEqual([...lineTrio]);
  });
});
