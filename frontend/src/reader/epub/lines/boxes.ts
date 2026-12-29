// Where pieces of text are, measured the way the text is read, and which ones share a line.

/**
 * Where a piece of text is. In a text read from left to right it is the place on the screen;
 * in any other, the same turned around: `left` is where the line starts and `top` is the side
 * of the line before.
 */
export type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

/** Turns a place on the screen into one along the text. */
export type Turn = (rect: DOMRect) => Box;

/** How the text of an element is read. */
export function turnOf(element: Element): Turn {
  const { direction, writingMode } = (element.ownerDocument.defaultView as Window).getComputedStyle(element);
  const vertical = /^(vertical|sideways)/.test(writingMode);
  // Lines go up in `sideways-lr`, unless the direction turns them again.
  const backwards = (direction === "rtl") !== (writingMode === "sideways-lr");
  const fromRight = writingMode.endsWith("-rl");
  return ({ left, right, top, bottom }) => {
    const [start, end] = vertical ? [top, bottom] : [left, right];
    const [before, after] = !vertical ? [top, bottom] : fromRight ? [-right, -left] : [left, right];
    return { left: backwards ? -end : start, right: backwards ? -start : end, top: before, bottom: after };
  };
}

/** The boxes of a range that show something. */
export function boxesOf(range: Range, turn: Turn): Box[] {
  return [...range.getClientRects()].filter(({ width, height }) => width > 0 && height > 0).map(turn);
}

/** Pieces of text, in reading order, by line. */
export function linesOf<T extends Box>(pieces: T[]): T[][] {
  const lines: T[][] = [];
  let last: T | null = null;
  for (const piece of pieces) {
    if (last && sameLine(last, piece)) lines.at(-1)?.push(piece);
    else lines.push([piece]);
    last = piece;
  }
  return lines;
}

/** Of the height of a letter, how far the middle of two pieces of a line may be. */
const NEAR = 0.35;
/** From here on, two pieces are of different sizes, such as a note number and a word. */
const LARGER = 1.2;

/**
 * Tall letters reach over the next line, so touching is not enough: the middles must be close.
 * A much smaller piece only needs its middle inside the other. Where they are along the line
 * says nothing: words of another direction go backwards in it.
 */
export function sameLine(one: Box, other: Box): boolean {
  const [small, large] = heightOf(one) <= heightOf(other) ? [one, other] : [other, one];
  const middle = middleOf(small);
  if (heightOf(large) > heightOf(small) * LARGER) return middle > large.top && middle < large.bottom;
  return Math.abs(middle - middleOf(large)) < heightOf(small) * NEAR;
}

const heightOf = ({ top, bottom }: Box) => bottom - top;
const middleOf = ({ top, bottom }: Box) => (top + bottom) / 2;
