import { useCallback, useEffect, useState } from "react";
import type { Backend, VoiceGender } from "../../contracts";
import { primaryLanguage } from "./voices";

/**
 * The language of the book, asked once: the one the user said or the one of its text. Until
 * the answer, and if it fails, what the file declares. `choose` saves a correction.
 */
export function useBookLanguage(backend: Backend, bookId: string, declared: string | null, onError: (reason: unknown) => void = () => {}) {
  const [answer, setAnswer] = useState<{ language: string | null } | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let gone = false;
    const settle = (language: string | null) => !gone && setAnswer({ language });
    backend.getBookLanguage(bookId).then(settle, () => settle(primaryLanguage(declared)));
    return () => {
      gone = true;
    };
  }, [backend, bookId, declared, asked]);
  /** The text of the book is another now. */
  const askAgain = useCallback(() => setAsked((times) => times + 1), []);
  const choose = useCallback(
    (language: string | null) => void backend.setBookLanguage(bookId, language).then((language) => setAnswer({ language }), onError),
    [backend, bookId, onError],
  );
  return { language: answer ? answer.language : primaryLanguage(declared), pending: answer === null, choose, askAgain };
}

/** Empty until the answer, and if it fails: the voices show only their names. */
export function useVoiceGenders(backend: Backend): Record<string, VoiceGender> {
  const [genders, setGenders] = useState<Record<string, VoiceGender>>({});
  useEffect(() => {
    let gone = false;
    backend.getVoiceGenders().then(
      (known) => !gone && setGenders(known),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [backend]);
  return genders;
}
