// The optional colors of the lines: each one goes from the color of the text to another,
// and the next one starts in the color where it ended, so the eye finds it.
import { contrast, MIN_CONTRAST, type PageColors } from "./pageColors";

/** Colors from one end to the other. */
export const LINE_STEPS = 12;

/** Where a word is on the page. */
export type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

/** The color of each word of a paragraph, from 0 to `LINE_STEPS - 1`, in reading order. */
export function lineSteps(words: Box[]): number[] {
  const lines = linesOf(words);
  // The last line may be short: all are measured against the widest.
  const width = Math.max(0, ...lines.map(widthOf));
  return lines.flatMap((line, index) => {
    const { left = 0 } = line[0] ?? {};
    return line.map((word) => {
      const part = width > 0 ? ((word.left + word.right) / 2 - left) / width : 0;
      const step = Math.min(LINE_STEPS - 1, Math.max(0, Math.floor(part * LINE_STEPS)));
      return index % 2 === 0 ? step : LINE_STEPS - 1 - step;
    });
  });
}

const widthOf = (line: Box[]) => (line.at(-1)?.right ?? 0) - (line[0]?.left ?? 0);

/** A word goes back to the left or, in the next column, up: another line. */
function linesOf(words: Box[]): Box[][] {
  const lines: Box[][] = [];
  let last: Box | null = null;
  for (const word of words) {
    const same = last && word.left >= last.left && word.top < last.bottom && word.bottom > last.top;
    if (same) lines.at(-1)?.push(word);
    else lines.push([word]);
    last = word;
  }
  return lines;
}

/** The `LINE_STEPS` colors, from the one of the text on. All of them read well on the page. */
export function lineColors(page: PageColors): string[] {
  const end = page.dark ? "#60A5FA" : "#1D4ED8";
  return Array.from({ length: LINE_STEPS }, (_, step) => {
    const color = mix(page.text, end, step / (LINE_STEPS - 1));
    return contrast(color, page.background) >= MIN_CONTRAST ? color : page.text;
  });
}

function mix(from: string, to: string, part: number): string {
  const channel = (color: string, start: number) => Number.parseInt(color.slice(start, start + 2), 16);
  return `#${[1, 3, 5].map((start) => Math.round(channel(from, start) * (1 - part) + channel(to, start) * part).toString(16).padStart(2, "0")).join("")}`;
}
