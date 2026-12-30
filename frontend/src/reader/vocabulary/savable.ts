import type { HighlightPlace, NotePlace } from "../../contracts";
import type { NewVocabWord } from "../../vocabulary/contracts";
import type { BookSelection } from "../types";

/** More than this is a passage, not a word or a short expression. */
const MAX_WORDS = 5;
const MAX_UNITS = 80;

/** What saving the selection would send; null when it cannot be saved as a word. */
export function savable({ place, text, sentence }: BookSelection): (() => NewVocabWord) | null {
  // A PDF word cut at the end of a line goes back together, as in its sentence.
  const word = (place && "parts" in place.anchor ? text.replace(/(\p{L})- (?=\p{Ll})/gu, "$1") : text).trim();
  if (!place || word.length > MAX_UNITS || word.split(/\s+/).length > MAX_WORDS || !/\p{L}/u.test(word)) return null;
  // The sentence is only cut out of the page when the user saves.
  return () => ({ word, sentence: sentence?.() ?? "", translation: null, place: pointOf(place) });
}

/** The point of a highlight, as a note would be at it: where to go back to. */
export function pointOf({ segment, offset, anchor }: HighlightPlace): NotePlace {
  if (!("parts" in anchor)) return { segment, offset, anchor: { cfi: anchor.cfi } };
  const part = anchor.parts[0];
  const { x = 0, y = 0, w = 0 } = part?.rects[0] ?? {};
  const page = part?.page ?? segment;
  return { segment: page, offset: Math.round(y * 1000), anchor: { page, y, x: Math.min(1, x + w / 2) } };
}
