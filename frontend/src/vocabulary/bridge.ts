import { invoke } from "@tauri-apps/api/core";
import type { VocabularyStore } from "./contracts";

/** The part of the bridge that keeps the words. */
export const vocabularyBridge: VocabularyStore = {
  saveWord: (bookId, word, replace) => invoke("save_word", { bookId, ...word, replace }),
  listWords: () => invoke("list_words"),
  updateWord: (id, translation, sentence) => invoke("update_word", { id, translation, sentence }),
  setWordLearned: (id, learned) => invoke("set_word_learned", { id, learned }),
  deleteWord: (id) => invoke("delete_word", { id }),
  exportVocabulary: (onlyNew) => invoke("export_vocabulary", { onlyNew }),
};
