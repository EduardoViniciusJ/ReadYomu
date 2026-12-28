// The text of a highlight: what is kept of it, and how to find it again when the
// place moved. Pages differ in white space (a paragraph may end without any), so
// comparing and searching ignore it. Positions are UTF-16 units, like `length`.
import { offsetOf, rangeAt } from "../textMatch";

/** The same limit as Rust's. */
const MAX_CONTEXT = 32;
/** Longer than any single character on screen, such as a family emoji. */
const LONGEST_CHARACTER = 64;
/** Without its neighbors, a shorter text could be anywhere. */
const LONG_ENOUGH = 20;

export interface Quote {
  quote: string;
  prefix: string;
  suffix: string;
}

export interface Span {
  start: number;
  end: number;
}

/** The text right before and after a span; an emoji or an accented letter never comes in half. */
export function contextOf(text: string, { start, end }: Span): Pick<Quote, "prefix" | "suffix"> {
  const before = charactersOf(text.slice(Math.max(start - LONGEST_CHARACTER, 0), start)).reverse();
  const after = charactersOf(text.slice(end, end + LONGEST_CHARACTER));
  return { prefix: fitting(before).reverse().join(""), suffix: fitting(after).join("") };
}

function charactersOf(text: string): string[] {
  return Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);
}

function fitting(characters: string[]): string[] {
  let size = 0;
  const past = characters.findIndex((character) => (size += character.length) > MAX_CONTEXT);
  return past < 0 ? characters : characters.slice(0, past);
}

/** The part of `root` a selection covers, without the spaces around it; null if nothing is left. */
export function spanOf(root: Node, range: Range): Span | null {
  const text = root.textContent ?? "";
  let start = offsetOf(root, range.startContainer, range.startOffset);
  let end = offsetOf(root, range.endContainer, range.endOffset);
  while (start < end && isSpace(text[start])) start++;
  while (end > start && isSpace(text[end - 1])) end--;
  return start < end ? { start, end } : null;
}

const isSpace = (char: string | undefined) => char !== undefined && /\s/.test(char);

const BLOCKS = "p, div, li, dt, dd, h1, h2, h3, h4, h5, h6, blockquote, pre, tr, td, th, figcaption, section, article, body";

/** The pieces of text inside a range, each with a range of its own. */
function* piecesOf(range: Range): Generator<{ node: Node; piece: Range }> {
  const root = range.commonAncestorContainer;
  const texts = (root.ownerDocument as Document).createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION);
  const first = root.nodeType === Node.TEXT_NODE ? root : texts.nextNode();
  for (let node = first; node; node = texts.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    const piece = (node.ownerDocument as Document).createRange();
    piece.selectNodeContents(node);
    if (node === range.startContainer) piece.setStart(node, range.startOffset);
    if (node === range.endContainer) piece.setEnd(node, range.endOffset);
    if (!piece.collapsed) yield { node, piece };
  }
}

/** The text as it reads: one space for any white space, a line break between paragraphs and `lineBreak` for a `<br>`. */
export function readable(range: Range, lineBreak = "\n"): string {
  let text = "";
  let block: Element | null | undefined;
  for (const { node, piece } of piecesOf(range)) {
    const current = node.parentElement?.closest(BLOCKS);
    if (block && current !== block) text += "\n";
    else if (block && comesAfterBreak(node)) text += lineBreak;
    // The white space between two paragraphs belongs to neither.
    if (piece.toString().trim() || current === block) text += piece.toString().replace(/\s+/g, " ");
    block = current;
  }
  return text.replace(/ *\n\s*/g, "\n").replace(/ {2,}/g, " ").trim();
}

function comesAfterBreak({ previousSibling, parentElement }: Node): boolean {
  const before = previousSibling ?? parentElement?.previousSibling;
  return before?.nodeName.toLowerCase() === "br";
}

/** Where the letters are. The range itself would also give the whole box of every paragraph in it. */
export function textRects(range: Range): DOMRect[] {
  return Array.from(piecesOf(range), ({ piece }) => visibleRects(piece)).flat();
}

/** The first of them, without measuring the rest of a long range. */
export function firstRect(range: Range): DOMRect | null {
  for (const { piece } of piecesOf(range)) {
    const [first] = visibleRects(piece);
    if (first) return first;
  }
  return null;
}

const visibleRects = (piece: Range) => Array.from(piece.getClientRects()).filter(({ width, height }) => width > 0 && height > 0);

export function sameText(a: string, b: string): boolean {
  return withoutSpaces(a) === withoutSpaces(b);
}

const withoutSpaces = (text: string) => text.replace(/\s+/g, "");

/**
 * Finds the text of a highlight: the place whose neighbors look most like the kept ones
 * and, between equals, the one nearest to `near`. Null if no place looks like it.
 */
export function findQuote(text: string, { quote, prefix, suffix }: Quote, near: number): Span | null {
  const wanted = withoutSpaces(quote);
  if (!wanted) return null;
  const { letters, places } = lettersOf(text);
  const before = withoutSpaces(prefix);
  const after = withoutSpaces(suffix);
  let best: (Span & { alike: number }) | null = null;
  let found = 0;
  for (let at = letters.indexOf(wanted); at >= 0; at = letters.indexOf(wanted, at + 1)) {
    found++;
    const past = at + wanted.length;
    const alike = alikeBefore(letters, at, before) + alikeAfter(letters, past, after);
    const start = places[at] ?? 0;
    const isBetter = !best || alike > best.alike || (alike === best.alike && Math.abs(start - near) < Math.abs(best.start - near));
    if (isBetter) best = { start, end: (places[past - 1] ?? 0) + 1, alike };
  }
  if (!best) return null;
  const neighborsAgree = best.alike * 2 >= before.length + after.length;
  return neighborsAgree || (found === 1 && wanted.length >= LONG_ENOUGH) ? { start: best.start, end: best.end } : null;
}

/** The text without white space, and where each unit of it was. */
function lettersOf(text: string): { letters: string; places: number[] } {
  const places: number[] = [];
  let letters = "";
  for (const { 0: word, index } of text.matchAll(/\S+/g)) {
    letters += word;
    for (let unit = 0; unit < word.length; unit++) places.push(index + unit);
  }
  return { letters, places };
}

export function alikeBefore(text: string, at: number, before: string): number {
  let count = 0;
  while (count < before.length && text[at - 1 - count] === before[before.length - 1 - count]) count++;
  return count;
}

export function alikeAfter(text: string, at: number, after: string): number {
  let count = 0;
  while (count < after.length && text[at + count] === after[count]) count++;
  return count;
}

/** The range of a highlight found again in `root`. */
export function findAgain(root: Node, quote: Quote, near: number): Range | null {
  const span = findQuote(root.textContent ?? "", quote, near);
  return span && rangeAt(root, span.start, span.end);
}
