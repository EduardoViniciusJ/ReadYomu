// The words of a run, cut where the line breaks: a text without spaces, a word with a hyphen
// or a long address is on more than one line.
import { type Box, boxesOf, sameLine, type Turn, turnOf } from "./boxes";
import type { Run } from "./runs";

/** They keep their own color. */
const KEEPS_COLOR = "a[href], pre, code, kbd, samp, tt";

/** A word, or the part of it on one line. */
export interface Piece {
  range: Range;
  box: Box;
  colored: boolean;
}

export function wordsIn(run: Run): Piece[] {
  const turn = turnOf(run.block);
  return run.texts.flatMap((text) => {
    const colored = text.parentElement?.closest(KEEPS_COLOR) === null;
    return [...(text.textContent ?? "").matchAll(/\S+/g)].flatMap(({ 0: word, index }) => partsOf(text, word, index, turn).map((part) => ({ ...part, colored })));
  });
}

type Part = Omit<Piece, "colored">;

/** Letters measured at a time: longer than any word, and than most lines without spaces. */
const REACH = 64;

function partsOf(text: Node, word: string, at: number, turn: Turn): Part[] {
  const measure = (from: number, to: number) => {
    const range = (text.ownerDocument as Document).createRange();
    range.setStart(text, at + from);
    range.setEnd(text, at + to);
    return { range, boxes: boxesOf(range, turn) };
  };
  const parts: Part[] = [];
  let start = 0;
  while (start < word.length) {
    const whole = measure(start, Math.min(word.length, start + REACH));
    const [first] = whole.boxes;
    if (!first) break;
    // Nearly every word is on one line, and measured only once.
    const inOne = word.length - start <= REACH && whole.boxes.every((other) => sameLine(first, other));
    // The letter after a break has the hyphen as its first box, on the line before.
    const box = inOne ? first : (measure(start, letterEnd(word, start + 1)).boxes.at(-1) ?? first);
    const fits = (to: number) => {
      const last = measure(start, to).boxes.at(-1);
      return !last || sameLine(box, last);
    };
    const end = inOne ? word.length : lineEnd(word, start, fits);
    parts.push({ range: inOne ? whole.range : measure(start, end).range, box });
    start = end;
  }
  return parts;
}

/** Where the line that begins at `start` ends. It looks further while all fits, then halves. */
function lineEnd(word: string, start: number, fits: (to: number) => boolean): number {
  let here = start + 1;
  let reach = REACH;
  while (here < word.length && fits(Math.min(word.length, start + reach))) {
    here = Math.min(word.length, start + reach);
    reach *= 2;
  }
  let past = Math.min(word.length + 1, start + reach);
  while (past - here > 1) {
    const middle = Math.floor((here + past) / 2);
    if (fits(middle)) here = middle;
    else past = middle;
  }
  return letterEnd(word, here);
}

/** Two units may be only one sign: never between them. */
const letterEnd = (word: string, at: number) => (/[\ud800-\udbff]/.test(word.charAt(at - 1)) ? Math.min(word.length, at + 1) : at);
