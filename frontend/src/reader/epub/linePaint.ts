// Paints the colors of the lines without touching the HTML of the book: the highlights
// and the saved position count on it as it is.
import { type Box, LINE_STEPS, lineSteps } from "./lineColors";

const BLOCKS = "p, li, dd, dt, blockquote, div";
/** They keep their own color. */
const KEEPS_COLOR = "a[href], pre, code, kbd, samp, tt";

/** The name in `::highlight()` of each step. */
export const lineHighlight = (step: number) => `line-${step}`;

type BookWindow = Window & typeof globalThis;

/** Colors the text on screen and one screen to each side, so a turned page is ready. */
export function paintLines(visible: Range) {
  const { doc, view } = pageOf(visible);
  if (!doc || !view?.CSS?.highlights) return;
  const ranges: Range[][] = Array.from({ length: LINE_STEPS }, () => []);
  const screen = visible.getBoundingClientRect();
  for (const block of doc.querySelectorAll(BLOCKS)) {
    if (!isNear(block.getBoundingClientRect(), screen)) continue;
    // The whole paragraph, even off screen: the lines before set the color of the next.
    const words = wordsIn(block);
    lineSteps(words.map(({ box }) => box)).forEach((step, index) => {
      const word = words[index];
      if (word?.colored) ranges[step]?.push(word.range);
    });
  }
  ranges.forEach((of, step) => {
    const highlight = new view.Highlight(...of);
    // The marks of the search and of the voice win.
    highlight.priority = -1;
    view.CSS.highlights.set(lineHighlight(step), highlight);
  });
}

export function clearLines(doc: Document) {
  for (let step = 0; step < LINE_STEPS; step++) doc.defaultView?.CSS?.highlights?.delete(lineHighlight(step));
}

function pageOf(range: Range) {
  const doc = range.startContainer.ownerDocument;
  return { doc, view: doc?.defaultView as BookWindow | null | undefined };
}

function isNear(box: DOMRect, screen: DOMRect): boolean {
  const { width, height } = screen;
  return box.right > screen.left - width && box.left < screen.right + width && box.bottom > screen.top - height && box.top < screen.bottom + height;
}

interface PageWord {
  range: Range;
  box: Box;
  colored: boolean;
}

/** The words right in the block, not the ones of a block inside it. */
function wordsIn(block: Element): PageWord[] {
  const doc = block.ownerDocument;
  const texts = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION);
  const words: PageWord[] = [];
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const parent = node.parentElement;
    if (parent?.closest(BLOCKS) !== block) continue;
    const colored = parent.closest(KEEPS_COLOR) === null;
    for (const { 0: word, index } of (node.textContent ?? "").matchAll(/\S+/g)) {
      const range = doc.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      // A word split at the end of the line counts where it starts.
      const box = range.getClientRects()[0];
      if (box) words.push({ range, box, colored });
    }
  }
  return words;
}
