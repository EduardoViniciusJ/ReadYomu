import { describe, expect, it } from "vitest";
import type { LineGradient, PageTheme } from "../../../contracts";
import { DEFAULT_READING_SETTINGS } from "../../../dev/sampleBackend";
import { bookStyle } from "../bookStyle";
import { contrast, customPage, MIN_CONTRAST, pageColors, PRESET_COLORS } from "../pageColors";
import { paint, useFakePage } from "./fakePage";
import { GRADIENT_PAIRS, gradientColors, gradientSteps, LINE_STEPS } from "./gradient";
import { paintLines } from "./index";
import type { Box } from "./boxes";

useFakePage();

const LAST = LINE_STEPS - 1;

/** A line of `count` words, each 10 wide and 20 tall. */
const line = (count: number, top: number, left = 0): Box[] =>
  Array.from({ length: count }, (_, index) => ({ left: left + index * 10, right: left + (index + 1) * 10, top, bottom: top + 20 }));

const rises = (steps: number[]) => steps.every((step, index) => index === 0 || step >= (steps[index - 1] as number));
const falls = (steps: number[]) => rises([...steps].reverse());

describe("gradientSteps", () => {
  it("goes from one end to the other, and the next line comes back", () => {
    const steps = gradientSteps([...line(40, 0), ...line(40, 30), ...line(40, 60)]);
    expect(steps).toHaveLength(120);
    const [first, second, third] = [steps.slice(0, 40), steps.slice(40, 80), steps.slice(80)];
    expect([first[0], first[39]]).toEqual([0, LAST]);
    expect([second[0], second[39]]).toEqual([LAST, 0]);
    expect([third[0], third[39]]).toEqual([0, LAST]);
    expect([rises(first), falls(second), rises(third)]).toEqual([true, true, true]);
  });

  it("measures a short last line against the whole width", () => {
    const steps = gradientSteps([...line(40, 0), ...line(40, 30), ...line(10, 60)]);
    expect(steps[80]).toBe(0);
    expect(steps[89]).toBeLessThan(LAST / 2);
  });

  it("starts another line in the next column, even higher on the page", () => {
    const steps = gradientSteps([...line(40, 300), ...line(40, 0, 500)]);
    expect([steps[0], steps[39], steps[40], steps[79]]).toEqual([0, LAST, LAST, 0]);
  });

  it("keeps in its line a word a little higher or lower, such as a note number", () => {
    const words = line(40, 100);
    words[20] = { ...(words[20] as Box), top: 96, bottom: 108 };
    const steps = gradientSteps(words);
    expect(steps[39]).toBe(LAST);
    expect(rises(steps)).toBe(true);
  });

  it("has nothing to color without words", () => {
    expect(gradientSteps([])).toEqual([]);
  });
});

const PAIRS = Object.keys(GRADIENT_PAIRS) as LineGradient[];
const THEMES: PageTheme[] = ["light", "sepia", "gray", "dark", "contrast"];
const PAGES = [
  ...THEMES.map((pageTheme) => [pageTheme, pageColors({ ...DEFAULT_READING_SETTINGS, pageTheme })] as const),
  ...PRESET_COLORS.map((color) => [color, customPage(color)] as const),
];

describe.each(PAGES)("on the %s page", (_name, page) => {
  it.each(PAIRS)("every color of the %s line reads at 4.5:1 or more, from the color of the text to another", (pair) => {
    const colors = gradientColors(page, pair);
    expect(colors).toHaveLength(LINE_STEPS);
    expect(colors[0]?.toLowerCase()).toBe(page.text.toLowerCase());
    expect(new Set(colors).size).toBe(LINE_STEPS);
    for (const color of colors) expect(contrast(color, page.background), color).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });
});

it("on any color picked by hand, the lines still read well", () => {
  for (const background of ["#e10096", "#7f7f7f", "#808000", "#ff0000", "#00a0a0", "#ff8000"]) {
    const page = customPage(background);
    for (const color of PAIRS.flatMap((pair) => gradientColors(page, pair))) expect(contrast(color, background), `${color} on ${background}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
  }
});

it("the blue pair ends where the only gradient did before there were others", () => {
  for (const [name, page] of PAGES) expect(gradientColors(page, "blue").at(-1), name).toBe(page.dark ? "#60a5fa" : "#1d4ed8");
});

describe("the gradient on the page", () => {
  it("starts each line in the color where the one before ended, without touching the page", () => {
    const html = "<p>aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii</p>";
    const { stepOf } = paint(html, "gradient");
    expect(stepOf("aaaa")).toBeLessThan(stepOf("dddd")!);
    expect(stepOf("ffff")).toBeGreaterThan(stepOf("iiii")!);
    expect(document.body.innerHTML).toBe(html);
  });

  it("leaves highlighted words in the color of the text", () => {
    const { visible, stepOf } = paint("<p>one two three</p>", "gradient");
    const mark = document.createRange();
    const text = document.querySelector("p")?.firstChild as Text;
    mark.setStart(text, 4);
    mark.setEnd(text, 7);
    paintLines(visible, "gradient", [mark]);
    expect([stepOf("one"), stepOf("two"), stepOf("three")]).toEqual([expect.any(Number), undefined, expect.any(Number)]);
  });
});

describe("the colors in the style of the book", () => {
  it("are there only when turned on", () => {
    expect(bookStyle(DEFAULT_READING_SETTINGS)).not.toContain("::highlight(line-");
    const style = bookStyle({ ...DEFAULT_READING_SETTINGS, lineMode: "gradient" });
    expect(style.match(/::highlight\(line-gradient-\d+\) \{ color: #[0-9a-f]{6}/gi)).toHaveLength(LINE_STEPS);
  });
});
