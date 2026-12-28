import { useEffect, useState } from "react";
import type { Backend, VoiceGender } from "../../contracts";
import { primaryLanguage } from "./voices";

/** The language to read the book in, asked once. Until the answer, and if it fails, what the file declares. */
export function useBookLanguage(backend: Backend, bookId: string, declared: string | null) {
  const [answer, setAnswer] = useState<{ language: string | null } | null>(null);
  useEffect(() => {
    let gone = false;
    const settle = (language: string | null) => !gone && setAnswer({ language });
    backend.getBookLanguage(bookId).then(settle, () => settle(primaryLanguage(declared)));
    return () => {
      gone = true;
    };
  }, [backend, bookId, declared]);
  return { language: answer ? answer.language : primaryLanguage(declared), pending: answer === null };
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
