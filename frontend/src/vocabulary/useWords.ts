import { useEffect, useState } from "react";
import { errorKey } from "../errors";
import type { MessageKey } from "../i18n";
import type { VocabularyStore, VocabWord } from "./contracts";

/** The saved words and what changes them. */
export function useWords(backend: VocabularyStore) {
  const [words, setWords] = useState<VocabWord[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  useEffect(() => {
    let gone = false;
    backend.listWords().then(
      (listed) => !gone && setWords(listed),
      (reason: unknown) => !gone && setError(errorKey(reason)),
    );
    return () => {
      gone = true;
    };
  }, [backend]);

  /** False when it failed; the screen says why. */
  const run = async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
      return true;
    } catch (reason) {
      setError(errorKey(reason));
      return false;
    }
  };
  const put = (changed: VocabWord) => setWords((list) => list && list.map((word) => (word.id === changed.id ? changed : word)));
  return {
    words,
    error,
    edit: (id: string, translation: string, sentence: string) => run(async () => put(await backend.updateWord(id, translation, sentence))),
    setLearned: (id: string, learned: boolean) => run(async () => put(await backend.setWordLearned(id, learned))),
    /** Throws: the dialog that asked says why. */
    remove: async (id: string) => {
      await backend.deleteWord(id);
      setWords((list) => list && list.filter((word) => word.id !== id));
    },
  };
}
