// How many lines come before each run of a chapter. All are counted at once, the first time
// one is asked for, and kept until the lines break somewhere else.
import { boxesOf, linesOf, turnOf } from "./boxes";
import { forgetRuns, type Run, runsOf } from "./runs";

interface Count {
  /** The size of the chapter when it was counted. */
  size: string;
  /** By the index of the run. */
  before: number[];
}

const counts = new WeakMap<Document, Count>();

export function linesBefore({ block: { ownerDocument: doc }, index }: Run): number {
  const size = sizeOf(doc);
  let count = counts.get(doc);
  if (count?.size !== size) {
    count = { size, before: countLines(doc) };
    counts.set(doc, count);
  }
  return count.before[index] ?? 0;
}

/** The letter or the page changed: the lines break somewhere else. */
export function forgetLines(doc: Document) {
  counts.delete(doc);
  forgetRuns(doc);
}

/** Now and once its fonts are there, which may break the lines and leave the page as large as it was. */
export function onNewLines(doc: Document, recolor: () => void) {
  const again = () => {
    forgetLines(doc);
    recolor();
  };
  again();
  void doc.fonts?.ready.then(again);
}

/** Also tells when something else, such as an image, arrived late. */
const sizeOf = ({ documentElement: { scrollWidth, scrollHeight } }: Document) => `${scrollWidth} ${scrollHeight}`;

function countLines(doc: Document): number[] {
  let total = 0;
  return runsOf(doc).map((run) => {
    const before = total;
    total += linesIn(run);
    return before;
  });
}

/** One box for each line of each text: far fewer than one for each word. */
function linesIn({ block, texts }: Run): number {
  const turn = turnOf(block);
  const range = block.ownerDocument.createRange();
  const boxes = texts.flatMap((text) => {
    range.selectNodeContents(text);
    return boxesOf(range, turn);
  });
  return linesOf(boxes).length;
}
