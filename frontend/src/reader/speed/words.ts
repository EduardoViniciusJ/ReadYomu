// The words of a sentence, one at a time, and the letter of each that guides the eye.

/** One word as it is shown, with the punctuation around it. */
export interface Word {
  text: string;
  /** Where it is in the text of the sentence, in UTF-16 units. */
  start: number;
  end: number;
}

/** Letters as the reader sees them. Longer ones are cut: book text is not trusted. */
export const MAX_WORD_LETTERS = 30;

/** Blanks end a word, and so does a long dash with something after it. */
const PIECE = /[^\s—]*—+|[^\s—]+/gu;
const SPOKEN = /[\p{L}\p{N}]/u;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The letters of a text as the reader sees them: an accent goes with its letter. */
export const lettersOf = (text: string): string[] => Array.from(graphemes.segment(text), ({ segment }) => segment);
export const isSpoken = (letter: string) => SPOKEN.test(letter);

/** The words of a sentence whose blanks are single spaces (sentences.ts). */
export function wordsOf(sentence: string): Word[] {
  const words: Word[] = [];
  // Where signs alone start, still without a word to go with.
  let waiting: number | null = null;
  for (const { 0: piece, index } of sentence.matchAll(PIECE)) {
    const end = index + piece.length;
    if (!isSpoken(piece)) {
      waiting ??= index;
      continue;
    }
    words.push(...cut(sentence, waiting ?? index, end));
    waiting = null;
  }
  if (waiting === null) return words;
  const last = words.pop();
  return [...words, ...cut(sentence, last?.start ?? waiting, sentence.trimEnd().length)];
}

function cut(sentence: string, start: number, end: number): Word[] {
  const letters = lettersOf(sentence.slice(start, end));
  const words: Word[] = [];
  for (let from = 0, at = start; from < letters.length; from += MAX_WORD_LETTERS) {
    const text = letters.slice(from, from + MAX_WORD_LETTERS).join("");
    words.push({ text, start: at, end: at + text.length });
    at += text.length;
  }
  return words;
}

/** A word around the letter that guides the eye. */
export interface GuidedWord {
  before: string;
  letter: string;
  after: string;
}

export function guided(word: string): GuidedWord {
  const letters = lettersOf(word);
  const spoken = letters.flatMap((letter, index) => (isSpoken(letter) ? [index] : []));
  const at = spoken[guideOf(spoken.length)] ?? 0;
  return { before: letters.slice(0, at).join(""), letter: letters[at] ?? "", after: letters.slice(at + 1).join("") };
}

/** Which letter, from 0: a little before the middle, where the eye takes in the whole word. */
function guideOf(length: number): number {
  if (length < 2) return 0;
  return Math.min(4, Math.floor((length + 2) / 4));
}
