/** Far beyond a paragraph: each sentence is a request. */
export const MAX_UNITS = 3000;

export const isTooLong = (sentences: string[]) => sentences.reduce((sum, { length }) => sum + length, 0) > MAX_UNITS;
