// Finds a search result in the text on screen and marks it, without touching the page's HTML.

const MARK = "search";

/** Every place of `match` in `text`. `gap` is what a space of it may be in the text. */
function placesOf(text: string, match: string, gap: string): [number, number][] {
  const words = match.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const pattern = new RegExp(words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(gap), "g");
  return Array.from(text.matchAll(pattern), (found) => [found.index, found.index + found[0].length]);
}

/** `match` at `offset` of the text or, if the text is not there, the nearest one. */
export function rangeNear(root: Node, match: string, offset: number): Range | null {
  const distance = ([start]: [number, number]) => Math.abs(start - offset);
  const [first, ...rest] = placesOf(root.textContent ?? "", match, "\\s+");
  if (!first) return null;
  const [start, end] = rest.reduce((best, place) => (distance(place) < distance(best) ? place : best), first);
  return rangeAt(root, start, end);
}

/** The `occurrence`-th `match` (from 0). A PDF text layer may have no space between lines. */
export function rangeOfOccurrence(root: Node, match: string, occurrence: number): Range | null {
  const places = placesOf(root.textContent ?? "", match, "\\s*");
  const place = places[occurrence] ?? places.at(-1);
  return place ? rangeAt(root, ...place) : null;
}

/** The range between two UTF-16 units of the text of `root`; past the end, its end. */
export function rangeAt(root: Node, start: number, end: number): Range {
  const doc = root.ownerDocument as Document;
  const range = doc.createRange();
  range.selectNodeContents(root);
  range.collapse(false);
  const texts = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION);
  let before = 0;
  let started = false;
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const after = before + (node.nodeValue?.length ?? 0);
    if (!started && start < after) {
      range.setStart(node, start - before);
      started = true;
    }
    if (started && end <= after) {
      range.setEnd(node, end - before);
      return range;
    }
    before = after;
  }
  if (started) range.setEnd(root, root.childNodes.length);
  return range;
}

/** How many UTF-16 units of the text of `root` come before a point in it. */
export function offsetOf(root: Node, node: Node, offset: number): number {
  const range = (root.ownerDocument as Document).createRange();
  range.setStart(root, 0);
  // A point before `root` moves the start along and leaves nothing in between.
  range.setEnd(node, offset);
  return range.startContainer === root ? range.toString().length : 0;
}

/** Marks the range in its own document, or nothing. The color is in `::highlight(name)`. */
export function markRange(range: Range, name: string = MARK) {
  const view = range.startContainer.ownerDocument?.defaultView as (Window & typeof globalThis) | null;
  // An old web view without the Highlight API still jumps to the place.
  if (view?.CSS?.highlights) view.CSS.highlights.set(name, new view.Highlight(range));
}

export function clearMark(doc: Document) {
  doc.defaultView?.CSS?.highlights?.delete(MARK);
}

/** What is marked in the page of the app, which has the text of every PDF open. */
const marked = new Set<Range>();

/** Marks the range next to those already marked, as in the split screen. Returns how to take only it away. */
export function addMark(range: Range): () => void {
  const view = range.startContainer.ownerDocument?.defaultView as (Window & typeof globalThis) | null;
  const paint = () => {
    if (marked.size === 0) view?.CSS?.highlights?.delete(MARK);
    else if (view?.CSS?.highlights) view.CSS.highlights.set(MARK, new view.Highlight(...marked));
  };
  marked.add(range);
  paint();
  return () => {
    marked.delete(range);
    paint();
  };
}
