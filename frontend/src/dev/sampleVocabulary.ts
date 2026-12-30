// Development only, part of sampleBackend.ts: the saved words in memory.
import type { BookSummary } from "../contracts";
import type { VocabWord, VocabularyStore } from "../vocabulary/contracts";

export function sampleVocabulary(findBook: (id: string) => BookSummary | undefined, words: VocabWord[] = []): VocabularyStore {
  let count = words.length;
  const change = (id: string, fields: Partial<VocabWord>) => {
    const found = words.find((word) => word.id === id);
    if (!found) throw { code: "not_found" };
    const changed = { ...found, ...fields };
    words = words.map((word) => (word === found ? changed : word));
    return changed;
  };
  return {
    saveWord: async (bookId, { word, sentence, translation, place }, replace) => {
      const book = findBook(bookId);
      const language = book?.language ?? "";
      const found = words.find((one) => one.language === language && one.word.toLowerCase() === word.toLowerCase());
      const at = { sentence, bookId, bookTitle: book?.title ?? "", ...place };
      if (found) {
        const kept = { translation: (replace && translation) || found.translation || translation || "" };
        return { status: replace ? "replaced" : "exists", word: change(found.id, replace ? { ...at, ...kept } : kept) };
      }
      const now = Date.now();
      const added: VocabWord = { id: `word-${++count}`, word, language, translation: translation ?? "", toLanguage: "pt-BR", ...at, learned: false, createdAt: now, updatedAt: now };
      words = [added, ...words];
      return { status: "saved", word: added };
    },
    listWords: async () => words,
    updateWord: async (id, translation, sentence) => change(id, { translation: translation.trim(), sentence: sentence.trim(), updatedAt: Date.now() }),
    setWordLearned: async (id, learned) => change(id, { learned }),
    deleteWord: async (id) => {
      if (!words.some((word) => word.id === id)) throw { code: "not_found" };
      words = words.filter((word) => word.id !== id);
    },
    // There is no file in the browser.
    exportVocabulary: async (onlyNew) => words.filter((word) => !onlyNew || !word.learned).length,
  };
}
