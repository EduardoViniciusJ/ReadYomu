import type { NoteAnchor, NotePlace } from "../contracts";

// Mirrors backend/src/ipc/vocabulary.rs and backend/src/store/vocabulary.rs.

export interface VocabWord {
  id: string;
  word: string;
  /** Of the book it came from; empty when not known. */
  language: string;
  /** Empty when there is none. */
  translation: string;
  toLanguage: string;
  /** Empty when not known. */
  sentence: string;
  /** Null when the book is not in the library anymore. */
  bookId: string | null;
  bookTitle: string;
  segment: number;
  offset: number;
  anchor: NoteAnchor;
  learned: boolean;
  createdAt: number;
  updatedAt: number;
}

/** What is saved of a word in a book. Rust tells the languages and the book. */
export interface NewVocabWord {
  word: string;
  sentence: string;
  translation: string | null;
  place: NotePlace;
}

export interface SavedWord {
  /** `exists`: it was already there and kept its sentence. */
  status: "saved" | "exists" | "replaced";
  word: VocabWord;
}

export interface VocabularyStore {
  /** `replace`: a word already saved takes this sentence and place. */
  saveWord(bookId: string, word: NewVocabWord, replace: boolean): Promise<SavedWord>;
  /** The newest first. */
  listWords(): Promise<VocabWord[]>;
  updateWord(id: string, translation: string, sentence: string): Promise<VocabWord>;
  setWordLearned(id: string, learned: boolean): Promise<VocabWord>;
  deleteWord(id: string): Promise<void>;
  /** Asks where to save. How many words went; null when the user gave up. */
  exportVocabulary(onlyNew: boolean): Promise<number | null>;
}
