// The words around the screen, kept from one page to the next: measuring them is what takes
// time, and a turned page brings only one new screen of them.
import { type Run, runsOf } from "./runs";
import { type Piece, wordsIn } from "./words";

interface Measured {
  /** The size of the run then: with another, its lines may break somewhere else. */
  size: string;
  words: Piece[];
}

/** By run, so `forgetLines`, which makes new ones, also forgets the words. */
const kept = new WeakMap<Document, Map<Run, Measured>>();

/** The runs up to one screen away from it, with all their words, even the ones further away. */
export function nearWords(doc: Document, screen: DOMRect): { run: Run; words: Piece[] }[] {
  const before = kept.get(doc);
  const now = new Map<Run, Measured>();
  for (const run of runsOf(doc)) {
    // The box of the block is quicker to get, and nearly always enough to leave a run out.
    if (!isNear(run.block.getBoundingClientRect(), screen)) continue;
    const box = run.range.getBoundingClientRect();
    if (!isNear(box, screen)) continue;
    const size = `${box.width} ${box.height}`;
    const known = before?.get(run);
    now.set(run, known?.size === size ? known : { size, words: wordsIn(run) });
  }
  kept.set(doc, now);
  return [...now].map(([run, { words }]) => ({ run, words }));
}

function isNear(box: DOMRect, screen: DOMRect): boolean {
  const { width, height } = screen;
  return box.right > screen.left - width && box.left < screen.right + width && box.bottom > screen.top - height && box.top < screen.bottom + height;
}
