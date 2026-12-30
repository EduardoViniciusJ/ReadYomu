const LETTER = /\p{L}/u;
/** Written with no blanks between the words, and the system only guesses badly where one ends.
    Chinese and Japanese have no blanks either, but the system knows their words. */
const UNCUT = /\p{Script=Thai}/u;

/** Where the word at `index` of a sentence starts and ends. */
export function wordAt(text: string, index: number, language: string | null): [number, number] | null {
  const found = segmenterFor(language).segment(text).containing(index);
  if (!found?.isWordLike || !LETTER.test(found.segment) || UNCUT.test(found.segment)) return null;
  return [found.index, found.index + found.segment.length];
}

/** The language of a book comes from its file: a bad tag means the system's rules. */
function segmenterFor(language: string | null): Intl.Segmenter {
  try {
    return new Intl.Segmenter(language ?? undefined, { granularity: "word" });
  } catch {
    return new Intl.Segmenter(undefined, { granularity: "word" });
  }
}
