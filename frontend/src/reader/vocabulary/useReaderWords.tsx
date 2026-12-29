import { useCallback, useEffect, useMemo, useState } from "react";
import type { Backend, BookSummary } from "../../contracts";
import { errorKey } from "../../errors";
import type { MessageKey, Messages } from "../../i18n";
import type { VocabWord } from "../../vocabulary/contracts";
import type { SaveWord } from "./useSaveWord";
import { WordCard } from "./WordCard";

/** Without spaces between words, a form cannot be told from a part of another. */
const NOT_MARKED = ["ja", "zh"];

/** The saved words of the open book: what to underline, the card of one, and saving. */
/** `read`: the language the reader has for the book, which the user may correct. */
export function useReaderWords(backend: Backend, book: BookSummary, t: Messages, read?: string | null) {
  const [all, setAll] = useState<VocabWord[]>([]);
  const [language, setLanguage] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const [error, setError] = useState<MessageKey | null>(null);
  const [open, setOpen] = useState<{ id: string; rect: DOMRect } | null>(null);

  useEffect(() => {
    let gone = false;
    // Without the words the book is read just the same: the Vocabulary screen says why.
    void Promise.all([backend.listWords(), backend.getBookLanguage(book.id)]).then(
      ([words, found]) => {
        if (gone) return;
        setAll(words);
        setLanguage(found);
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [backend, book.id, turn, read]);

  const studied = useMemo(() => {
    if (language && NOT_MARKED.includes(language)) return [];
    // With the language unknown, only the words saved from this very book are sure to fit.
    const fits = (word: VocabWord) => (language ? word.language === language : word.language === "" && word.bookId === book.id);
    return all.filter((word) => !word.learned && fits(word));
  }, [all, language, book.id]);
  const words = useMemo(() => studied.map((one) => one.word), [studied]);
  const show = useCallback(
    (word: string, rect: DOMRect) => {
      const found = studied.find((one) => one.word === word);
      if (!found) return;
      setError(null);
      setOpen({ id: found.id, rect });
    },
    [studied],
  );
  const save: SaveWord = async (word, replace) => {
    const answer = await backend.saveWord(book.id, word, replace);
    setTurn((turns) => turns + 1);
    return answer;
  };
  const close = () => setOpen(null);
  const shown = open && studied.find((one) => one.id === open.id);
  const learned = (id: string) => {
    setError(null);
    void backend.setWordLearned(id, true).then(
      () => {
        close();
        setTurn((turns) => turns + 1);
      },
      (reason: unknown) => setError(errorKey(reason)),
    );
  };
  const card = open && shown && <WordCard word={shown} rect={open.rect} onLearned={() => learned(shown.id)} onClose={close} error={error} t={t} />;
  return { words, show, save, card, close };
}
