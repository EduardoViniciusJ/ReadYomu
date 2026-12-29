// What every mode of the colors of the lines needs: painting the words on the page without
// touching the HTML of the book, for the highlights and the saved position count on it as it is.
import type { ReadingSettings } from "../../../contracts";
import type { PageColors } from "../pageColors";
import type { Box } from "./boxes";
import { nearWords } from "./nearWords";
import type { Run } from "./runs";

/** One way to color the lines. */
export interface LinePainter {
  /** The name in `::highlight()` of each color. */
  names: string[];
  /** Which of the colors each word of a run gets, in reading order. */
  stepsOf: (run: Run, words: Box[]) => number[];
  /** One for each name. All of them read well on the page. */
  colors: (page: PageColors, settings: ReadingSettings) => string[];
}

type BookWindow = Window & typeof globalThis;

/**
 * Colors the text on screen and one screen to each side, so a turned page is ready. The words
 * in `highlighted` stay in the color of the text: under a highlight, another could read badly.
 */
export function paintWords(visible: Range, { names, stepsOf }: LinePainter, highlighted: Range[]) {
  const { doc, view } = pageOf(visible);
  if (!doc || !view?.CSS?.highlights) return;
  const ranges: Range[][] = names.map(() => []);
  // All the words of a run, even off screen: the lines before set the color of the next.
  for (const { run, words } of nearWords(doc, visible.getBoundingClientRect())) {
    const marks = highlighted.filter((mark) => overlap(mark, run.range));
    stepsOf(run, words.map(({ box }) => box)).forEach((step, index) => {
      const word = words[index];
      if (word?.colored && !marks.some((mark) => overlap(mark, word.range))) ranges[step]?.push(word.range);
    });
  }
  names.forEach((name, step) => {
    const highlight = new view.Highlight(...(ranges[step] ?? []));
    // The marks of the search and of the voice win.
    highlight.priority = -1;
    view.CSS.highlights.set(name, highlight);
  });
}

export function clearWords(doc: Document, names: string[]) {
  for (const name of names) doc.defaultView?.CSS?.highlights?.delete(name);
}

function pageOf(range: Range) {
  const doc = range.startContainer.ownerDocument;
  return { doc, view: doc?.defaultView as BookWindow | null | undefined };
}

const overlap = (one: Range, other: Range) =>
  one.compareBoundaryPoints(Range.START_TO_END, other) > 0 && one.compareBoundaryPoints(Range.END_TO_START, other) < 0;
