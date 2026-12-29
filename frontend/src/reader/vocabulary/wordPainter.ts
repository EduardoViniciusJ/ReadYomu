import { findWords, type Marked } from "./findWords";

/** The name in `::highlight()`. Every side of a split screen adds to the same one. */
const NAME = "vocabulary";

function highlightOf(doc: Document): Highlight | null {
  const view = doc.defaultView;
  if (!view?.CSS?.highlights) return null;
  let highlight = view.CSS.highlights.get(NAME);
  if (!highlight) view.CSS.highlights.set(NAME, (highlight = new view.Highlight()));
  return highlight;
}

/** Underlines the saved words of the parts of a book on screen, and tells which one was clicked. */
export function createWordPainter() {
  let marks: Marked[] = [];
  const each = (change: (highlight: Highlight, range: Range) => void) => {
    for (const { range } of marks) {
      const doc = range.startContainer.ownerDocument;
      const highlight = doc && highlightOf(doc);
      if (highlight) change(highlight, range);
    }
  };
  const clear = () => {
    each((highlight, range) => highlight.delete(range));
    marks = [];
  };
  return {
    paint(roots: Node[], words: readonly string[]) {
      clear();
      marks = roots.flatMap((root) => findWords(root, words));
      each((highlight, range) => highlight.add(range));
    },
    /** The word under a point of the document. */
    wordAt(doc: Document, x: number, y: number): { word: string; rect: DOMRect } | null {
      for (const { word, range } of marks) {
        if (range.startContainer.ownerDocument !== doc) continue;
        const rect = Array.from(range.getClientRects?.() ?? []).find((one) => x >= one.left && x <= one.right && y >= one.top && y <= one.bottom);
        if (rect) return { word, rect };
      }
      return null;
    },
    clear,
  };
}
