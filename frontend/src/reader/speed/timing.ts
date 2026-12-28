// How long each word stays on screen.
import { isSpoken, lettersOf } from "./words";

/** Words per minute, without counting the pauses. The limits are the same as Rust's. */
export const MIN_WPM = 100;
export const MAX_WPM = 600;
export const WPM_STEP = 25;

/** What ends with the word. */
export type Ending = "sentence" | "paragraph" | null;

const MINUTE_MS = 60_000;
/** Letters read at a glance; each one more takes a little longer, up to a limit. */
const SHORT_WORD = 8;
const PER_LETTER = 0.05;
const MOST_FOR_LENGTH = 0.6;
/** Pauses, in plain words. */
const COMMA = 1;
const SENTENCE = 1.5;
const PARAGRAPH = 2.5;
/** At the end of the word, maybe before closing quotes and brackets. */
const PAUSING = /(?:[,;:…]|\.{3})[\p{Pe}\p{Pf}"']*$/u;

/** Milliseconds on screen. */
export function timeOf(word: string, ending: Ending, wpm: number): number {
  const letters = lettersOf(word).filter(isSpoken).length;
  const length = Math.min(Math.max(letters - SHORT_WORD, 0) * PER_LETTER, MOST_FOR_LENGTH);
  return (MINUTE_MS / wpm) * (1 + length + pauseOf(word, ending));
}

/** Only the longest one counts. */
function pauseOf(word: string, ending: Ending): number {
  if (ending === "paragraph") return PARAGRAPH;
  if (ending === "sentence") return SENTENCE;
  return PAUSING.test(word) ? COMMA : 0;
}

/** One step faster or slower, within the limits. */
export function nextSpeed(wpm: number, direction: 1 | -1): number {
  return Math.min(MAX_WPM, Math.max(MIN_WPM, wpm + direction * WPM_STEP));
}
