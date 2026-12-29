// The text of a chapter in reading order, in runs: the text right in a block, until another
// block starts. A block that goes on after one inside it has more than one.

const HEADINGS = "h1, h2, h3, h4, h5, h6";
const BLOCKS = "p, li, dd, dt, blockquote, div";
/** The small reading beside a Japanese or Chinese word is not in the line. */
const BESIDE = "rt, rp";

export interface Run {
  block: Element;
  texts: Node[];
  /** From the first text to the last. */
  range: Range;
  /** Its place among the runs of the chapter. */
  index: number;
}

const chapters = new WeakMap<Document, Run[]>();

/** Kept: the app never changes the text of the book. */
export function runsOf(doc: Document): Run[] {
  const known = chapters.get(doc);
  if (known) return known;
  const runs = readRuns(doc);
  chapters.set(doc, runs);
  return runs;
}

export function forgetRuns(doc: Document) {
  chapters.delete(doc);
}

function readRuns(doc: Document): Run[] {
  const runs: Run[] = [];
  const nodes = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION);
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    const block = blockOf(node);
    if (!block) continue;
    const last = runs.at(-1);
    if (last?.block === block) {
      last.texts.push(node);
      last.range.setEnd(node, node.textContent?.length ?? 0);
    } else {
      const range = doc.createRange();
      range.selectNodeContents(node);
      runs.push({ block, texts: [node], range, index: runs.length });
    }
  }
  return runs;
}

/** The block whose lines this text is in; null for blanks, headings and what is not in a line. */
function blockOf(text: Node): Element | null {
  const parent = text.textContent?.trim() ? text.parentElement : null;
  const block = parent?.closest(`${BLOCKS}, ${HEADINGS}`) ?? null;
  return block?.matches(HEADINGS) || parent?.closest(BESIDE) ? null : block;
}
