import type { VocabWord } from "./contracts";

export interface WordFilter {
  text: string;
  /** The title of the book: a removed one still has its words. Empty for all. */
  book: string;
  language: string;
  status: "all" | "learning" | "learned";
}

export const ALL_WORDS: WordFilter = { text: "", book: "", language: "", status: "all" };

/** Accents and capitals do not count in a search. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function filterWords(words: VocabWord[], { text, book, language, status }: WordFilter): VocabWord[] {
  const typed = plain(text.trim());
  return words.filter(
    (word) =>
      (!book || word.bookTitle === book) &&
      (!language || word.language === language) &&
      (status === "all" || word.learned === (status === "learned")) &&
      (!typed || [word.word, word.translation, word.sentence].some((one) => plain(one).includes(typed))),
  );
}
