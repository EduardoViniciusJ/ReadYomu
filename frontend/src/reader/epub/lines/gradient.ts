// The gradient, and nothing of any other mode: each line goes from the color of the text to
// another, and the next one starts in the color where it ended. To take it out, delete this
// file and its lines in index.ts.
import type { LineGradient } from "../../../contracts";
import { contrast, MIN_CONTRAST, mix, type PageColors, readableTone } from "../pageColors";
import { type Box, linesOf } from "./boxes";
import type { LinePainter } from "./page";

/** Colors from one end to the other. */
export const LINE_STEPS = 12;

/** Where each pair ends, on a light page and on a dark one. It starts in the color of the text. */
export const GRADIENT_PAIRS: Record<LineGradient, { light: string; dark: string }> = {
  blue: { light: "#1D4ED8", dark: "#60A5FA" },
  green: { light: "#15803D", dark: "#4ADE80" },
  purple: { light: "#7E22CE", dark: "#C084FC" },
  earth: { light: "#9A3412", dark: "#FB923C" },
  teal: { light: "#0F766E", dark: "#2DD4BF" },
};

export const gradient: LinePainter = {
  names: Array.from({ length: LINE_STEPS }, (_, step) => `line-gradient-${step}`),
  stepsOf: (_run, words) => gradientSteps(words),
  colors: (page, { lineGradient }) => gradientColors(page, lineGradient),
};

/** The color of each word of a paragraph, from 0 to `LINE_STEPS - 1`, in reading order. */
export function gradientSteps(words: Box[]): number[] {
  const lines = linesOf(words);
  // The last line may be short: all are measured against the widest.
  const width = Math.max(0, ...lines.map((line) => Math.max(...line.map(({ right }) => right)) - startOf(line)));
  return lines.flatMap((line, index) => {
    const left = startOf(line);
    return line.map((word) => {
      const part = width > 0 ? ((word.left + word.right) / 2 - left) / width : 0;
      const step = Math.min(LINE_STEPS - 1, Math.max(0, Math.floor(part * LINE_STEPS)));
      return index % 2 === 0 ? step : LINE_STEPS - 1 - step;
    });
  });
}

/** Not always the first word: one of another direction goes backwards. */
const startOf = (line: Box[]) => Math.min(...line.map(({ left }) => left));

/** The `LINE_STEPS` colors, from the one of the text on. All of them read well on the page. */
export function gradientColors(page: PageColors, pair: LineGradient): string[] {
  const end = readableTone(GRADIENT_PAIRS[pair][page.dark ? "dark" : "light"], page);
  return Array.from({ length: LINE_STEPS }, (_, step) => {
    const color = mix(page.text, end, step / (LINE_STEPS - 1));
    return contrast(color, page.background) >= MIN_CONTRAST ? color : page.text;
  });
}
