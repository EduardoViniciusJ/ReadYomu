import { sentencesOf } from "../speech/sentences";

export interface Marked {
  /** As it was saved. */
  word: string;
  range: Range;
}

/** Letters, their accents, numbers and hyphens: none may touch a whole word. */
const INSIDE = "[\\p{L}\\p{M}\\p{N}-]";
/** `can't` is not `can`, but the `'s` of a possessive leaves the word whole. */
const CONTRACTION = "['’](?!s(?!\\p{L}))\\p{L}";

/** Where the saved words are in `root`: whole words, in the form they were saved. */
export function findWords(root: Node, words: readonly string[]): Marked[] {
  if (words.length === 0) return [];
  const saved = new Map(words.map((word) => [word.toLowerCase(), word]));
  // The longest first: an expression wins over a word inside it.
  const longest = [...saved.keys()].sort((a, b) => b.length - a.length).map(escaped);
  const sought = new RegExp(`(?<!${INSIDE})(?:${longest.join("|")})(?!${INSIDE}|${CONTRACTION})`, "giu");
  const at = textNodes(root);
  return sentencesOf(root, null).flatMap((sentence) =>
    Array.from(sentence.text.matchAll(sought), ({ 0: found, index }) => {
      const range = at(sentence.offsetAt(index), sentence.offsetAt(index + found.length - 1) + 1);
      return { word: saved.get(found.toLowerCase()) ?? found, range };
    }),
  );
}

const escaped = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Makes ranges from offsets in the `textContent` of the root. */
function textNodes(root: Node): (start: number, end: number) => Range {
  const doc = root.ownerDocument as Document;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION);
  const nodes: { node: Node; from: number }[] = [];
  let length = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node, from: length });
    length += node.nodeValue?.length ?? 0;
  }
  /** The last node that starts before `offset`, or at it. */
  const nodeAt = (offset: number) => {
    let [low, high] = [0, nodes.length - 1];
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((nodes[middle]?.from ?? 0) <= offset) low = middle;
      else high = middle - 1;
    }
    return nodes[low] as { node: Node; from: number };
  };
  return (start, end) => {
    const range = doc.createRange();
    const [first, last] = [nodeAt(start), nodeAt(end - 1)];
    range.setStart(first.node, start - first.from);
    range.setEnd(last.node, end - last.from);
    return range;
  };
}
