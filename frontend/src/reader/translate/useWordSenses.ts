import { useEffect, useState } from "react";
import type { DictionaryStore, WordRequest, WordSenses } from "../../translation/contracts";

/**
 * What the dictionaries of this computer say about a word. `null` while they were not heard,
 * or when there is nothing to ask. A failure is no news for who is reading: it finds nothing.
 */
export function useWordSenses(backend: Pick<DictionaryStore, "lookUpWord">, asked: WordRequest | null): WordSenses[] | null {
  // Whoever asks may make a new object each time.
  const key = asked && JSON.stringify([asked.word, asked.from, asked.to, asked.translation]);
  const [heard, setHeard] = useState<{ key: string; found: WordSenses[] } | null>(null);
  useEffect(() => {
    if (!key) return;
    let gone = false;
    const [word, from, to, translation] = JSON.parse(key) as [string, string, string, string | null];
    const show = (found: WordSenses[]) => !gone && setHeard({ key, found });
    backend.lookUpWord({ word, from, to, translation }).then(show, () => show([]));
    return () => {
      gone = true;
    };
  }, [backend, key]);
  return key && heard?.key === key ? heard.found : null;
}
