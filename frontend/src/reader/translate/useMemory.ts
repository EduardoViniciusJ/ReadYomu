import { useCallback, useRef } from "react";
import type { Translated, TranslationRequest, TranslationStore, TranslatorId } from "../../translation/contracts";

const REMEMBERED = 200;

export type Translate = (request: TranslationRequest, done: (answer: Translated) => void, failed: (code: string) => void) => void;

/** Asks each text once. What came from another translator than the chosen one is asked again. */
export function useMemory(backend: Pick<TranslationStore, "translate">, chosen: TranslatorId): Translate {
  const known = useRef(new Map<string, Translated>());
  return useCallback(
    (request, done, failed) => {
      const key = JSON.stringify([chosen, request]);
      const found = known.current.get(key);
      if (found) return done(found);
      backend.translate(request).then(
        (answer) => {
          if (known.current.size >= REMEMBERED) known.current.clear();
          if (answer.translator === chosen) known.current.set(key, answer);
          done(answer);
        },
        (reason: unknown) => failed(codeOf(reason)),
      );
    },
    [backend, chosen],
  );
}

const codeOf = (reason: unknown) => {
  const code = (reason as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "unexpected";
};
