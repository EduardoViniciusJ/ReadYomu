import type { Rect } from "../model";

/** A line as the screen broke it. */
export interface Line extends Rect {
  text: string;
}

/** Where a piece of a text is, on the board; null when it takes no room. */
export type Measure = (from: number, to: number) => Rect | null;

interface Limits {
  /** Lines from here down cannot be seen. */
  bottom: number;
  /** For a text of one line that ends in "…" when it does not fit: how far it goes, and how wide the "…" is. */
  cut?: { right: number; dots: number };
}

/** Pieces of the same line, even with a letter from another font. */
const SAME_LINE = 3;

/**
 * The lines of a text, read from where each letter is. Breaking the text again, with other
 * rules, would give other lines.
 */
export function linesOf(text: string, measure: Measure, { bottom, cut }: Limits): Line[] {
  const lines: Line[] = [];
  let at = 0;
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) {
    const from = at;
    at += segment.length;
    const rect = measure(from, at);
    const blank = /^\s+$/.test(segment);
    // Spaces the screen joined or left out at the end of a line.
    if (!rect || (blank && rect.w === 0)) continue;
    if (rect.y >= bottom) break;
    const last = lines.at(-1);
    const same = last && Math.abs(last.y + last.h - (rect.y + rect.h)) < SAME_LINE;
    if (cut && rect.x + rect.w > cut.right) {
      if (last) endWithDots(last, cut);
      break;
    }
    const letter = blank ? " " : segment;
    if (same) {
      last.text += letter;
      last.w = rect.x + rect.w - last.x;
    } else lines.push({ ...rect, text: letter });
  }
  return lines.map((line) => ({ ...line, text: line.text.trimEnd() })).filter(({ text: letters }) => letters);
}

/** About as many letters as the "…" is wide leave. */
function endWithDots(line: Line, { right, dots }: { right: number; dots: number }) {
  const letters = Array.from(line.text);
  const each = line.w / Math.max(1, letters.length);
  const over = line.x + line.w + dots - right;
  if (over > 0) letters.splice(-Math.ceil(over / each));
  line.text = `${letters.join("").trimEnd()}…`;
}
