import type { NotePlace } from "../../contracts";
import { type Sentence, sentenceAt, sentencesOf } from "../speech/sentences";
import { rangeAt } from "../textMatch";
import { wordAt } from "./wordAt";

interface Point {
  x: number;
  y: number;
}

/** A letter of the page. */
export interface Letter {
  node: Node;
  offset: number;
}

export type LetterAt = (doc: Document, point: Point) => Letter | null;

/** What the mouse points to in the text of a book. */
export interface PointedText {
  /** One, or all of a paragraph, as they are translated. */
  sentences: string[];
  /** Only with a single sentence. */
  word: string | null;
  /** All of `sentences`, in the page. */
  range: Range;
  /** Of the word or, without one, of the letter, as the page counts it. */
  rect: DOMRect;
  /** The word or, without one, the letter. */
  spot: Range;
}

/** The same, told by a view that knows where it is in the book. */
export interface PlacedText extends PointedText {
  /** To go back to the word; null when the book cannot tell. */
  place(): NotePlace | null;
}

interface Options {
  language: string | null;
  /** The whole paragraph instead of the sentence. */
  paragraph?: boolean;
  /** Tests have no layout to look for the letter in. */
  letterAt?: LetterAt;
}

/** The text under a point of a page; null on a margin, a picture or a blank. */
export function textAt(doc: Document, point: Point, { language, paragraph = false, letterAt = letterUnder }: Options): PointedText | null {
  const letter = letterAt(doc, point);
  if (!letter || !letter.node.nodeValue?.[letter.offset]?.trim()) return null;
  const place = sentenceAt(letter.node, letter.offset, language);
  if (!place) return null;
  const { sentence, index, root } = place;
  if (paragraph) {
    const all = paragraphOf(sentencesOf(root, language), sentence.start);
    const range = rangeAt(root, all[0]?.start ?? sentence.start, all.at(-1)?.end ?? sentence.end);
    const spot = letterRange(letter);
    return { sentences: all.map(({ text }) => text), word: null, range, spot, rect: rectAt(spot, point) };
  }
  const word = wordAt(sentence.text, index, language);
  const spot = word ? rangeAt(root, sentence.offsetAt(word[0]), sentence.offsetAt(word[1] - 1) + 1) : letterRange(letter);
  return {
    sentences: [sentence.text],
    word: word && sentence.text.slice(...word),
    range: rangeAt(root, sentence.start, sentence.end),
    spot,
    rect: rectAt(spot, point),
  };
}

/** The sentences of the paragraph with the one that starts at `start`. */
function paragraphOf(sentences: Sentence[], start: number): Sentence[] {
  const at = sentences.findIndex((sentence) => sentence.start === start);
  const first = sentences.slice(0, at).map(({ endsBlock }) => endsBlock).lastIndexOf(true) + 1;
  const last = sentences.findIndex((sentence, index) => index >= at && sentence.endsBlock);
  return sentences.slice(first, last + 1);
}

/** The browser gives the nearest place between two letters, even far from any of them. */
const letterUnder: LetterAt = (doc, { x, y }) => {
  const caret = doc.caretRangeFromPoint?.(x, y);
  if (!caret || caret.startContainer.nodeType !== Node.TEXT_NODE) return null;
  const { startContainer: node, startOffset } = caret;
  for (const offset of [startOffset, startOffset - 1]) {
    if (offset < 0 || offset >= (node.nodeValue?.length ?? 0)) continue;
    if (Array.from(letterRange({ node, offset }).getClientRects()).some((rect) => holds(rect, x, y))) return { node, offset };
  }
  return null;
};

function letterRange({ node, offset }: Letter): Range {
  const range = (node.ownerDocument as Document).createRange();
  range.setStart(node, offset);
  range.setEnd(node, offset + 1);
  return range;
}

/** The part of a range at a point: a word may be cut in two lines. */
function rectAt(range: Range, { x, y }: Point): DOMRect {
  // jsdom has no layout, so no rectangles.
  const rects = Array.from(range.getClientRects?.() ?? []);
  return rects.find((rect) => holds(rect, x, y)) ?? rects[0] ?? new DOMRect(x, y, 0, 0);
}

export const holds = ({ left, right, top, bottom }: DOMRect, x: number, y: number) => x >= left && x <= right && y >= top && y <= bottom;
