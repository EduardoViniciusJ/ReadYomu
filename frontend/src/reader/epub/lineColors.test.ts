import { describe, expect, it } from "vitest";
import type { PageTheme } from "../../contracts";
import { DEFAULT_READING_SETTINGS } from "../../dev/sampleBackend";
import { type Box, LINE_STEPS, lineColors, lineSteps } from "./lineColors";
import { contrast, customPage, guideColor, MIN_CONTRAST, pageColors, PRESET_COLORS } from "./pageColors";

const LAST = LINE_STEPS - 1;

/** A line of `count` words, each 10 wide and 20 tall. */
const line = (count: number, top: number, left = 0): Box[] =>
  Array.from({ length: count }, (_, index) => ({ left: left + index * 10, right: left + (index + 1) * 10, top, bottom: top + 20 }));

const rises = (steps: number[]) => steps.every((step, index) => index === 0 || step >= (steps[index - 1] as number));
const falls = (steps: number[]) => rises([...steps].reverse());

describe("lineSteps", () => {
  it("goes from one end to the other, and the next line comes back", () => {
    const steps = lineSteps([...line(40, 0), ...line(40, 30), ...line(40, 60)]);
    expect(steps).toHaveLength(120);
    const [first, second, third] = [steps.slice(0, 40), steps.slice(40, 80), steps.slice(80)];
    expect([first[0], first[39]]).toEqual([0, LAST]);
    expect([second[0], second[39]]).toEqual([LAST, 0]);
    expect([third[0], third[39]]).toEqual([0, LAST]);
    expect([rises(first), falls(second), rises(third)]).toEqual([true, true, true]);
  });

  it("measures a short last line against the whole width", () => {
    const steps = lineSteps([...line(40, 0), ...line(40, 30), ...line(10, 60)]);
    expect(steps[80]).toBe(0);
    expect(steps[89]).toBeLessThan(LAST / 2);
  });

  it("starts another line in the next column, even higher on the page", () => {
    const steps = lineSteps([...line(40, 300), ...line(40, 0, 500)]);
    expect([steps[0], steps[39], steps[40], steps[79]]).toEqual([0, LAST, LAST, 0]);
  });

  it("keeps in its line a word a little higher or lower, such as a note number", () => {
    const words = line(40, 100);
    words[20] = { ...(words[20] as Box), top: 96, bottom: 108 };
    const steps = lineSteps(words);
    expect(steps[39]).toBe(LAST);
    expect(rises(steps)).toBe(true);
  });

  it("has nothing to color without words", () => {
    expect(lineSteps([])).toEqual([]);
  });
});

const THEMES: PageTheme[] = ["light", "sepia", "gray", "dark", "contrast"];
const PAGES = [
  ...THEMES.map((pageTheme) => [pageTheme, pageColors({ ...DEFAULT_READING_SETTINGS, pageTheme })] as const),
  ...PRESET_COLORS.map((color) => [color, customPage(color)] as const),
];

describe.each(PAGES)("on the %s page", (_name, page) => {
  it("every color of a line reads at 4.5:1 or more, from the color of the text to another", () => {
    const colors = lineColors(page);
    expect(colors).toHaveLength(LINE_STEPS);
    expect(colors[0]?.toLowerCase()).toBe(page.text.toLowerCase());
    expect(new Set(colors).size).toBe(LINE_STEPS);
    for (const color of colors) expect(contrast(color, page.background), color).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });

  it("the guide letter is red and reads at 4.5:1 or more", () => {
    const color = guideColor(page);
    const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
    expect(red - Math.max(green, blue), color).toBeGreaterThan(60);
    expect(contrast(color, page.background), color).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });
});

it("on any color picked by hand, the guide letter and the lines still read well", () => {
  for (const background of ["#e10096", "#7f7f7f", "#808000", "#ff0000", "#00a0a0", "#ff8000"]) {
    const page = customPage(background);
    for (const color of [guideColor(page), ...lineColors(page)]) expect(contrast(color, background), `${color} on ${background}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
  }
});
