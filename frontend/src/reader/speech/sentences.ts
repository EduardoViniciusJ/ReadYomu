/** One sentence of a page, as it is said and where it is in the text of the page. */
export interface Sentence {
  /** What is said: one space for every run of blanks. */
  text: string;
  /** Where it starts and ends in the `textContent` of the root, in UTF-16 units. */
  start: number;
  end: number;
  /** Where the unit `index` of `text` is in the `textContent` of the root. */
  offsetAt(index: number): number;
}

/** Longer ones are cut at a space: book text is not trusted. */
export const MAX_SENTENCE_UNITS = 400;

export function sentencesOf(_root: Node, _language: string | null): Sentence[] {
  return [];
}
