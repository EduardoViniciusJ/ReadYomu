// The three colors, and nothing of any other mode: each whole line in one of them, in turns.
import { readableTone } from "../pageColors";
import { type Box, linesOf } from "./boxes";
import { linesBefore } from "./lineCount";
import type { LinePainter } from "./page";

const COLORS = 3;

export const threeColors: LinePainter = {
  names: Array.from({ length: COLORS }, (_, color) => `line-three-${color}`),
  // The turns go on from one paragraph to the next: in a dialogue, each one is a single line.
  stepsOf: (run, words) => trioSteps(words, linesBefore(run)),
  colors: (page, { lineTrio }) => lineTrio.map((color) => readableTone(color, page)),
};

/** Which of the three colors each word gets, with `before` lines already on the page. */
export function trioSteps(words: Box[], before: number): number[] {
  return linesOf(words).flatMap((line, index) => line.map(() => (before + index) % COLORS));
}

