import { useCallback, useEffect, useRef, useState } from "react";
import type { Translated, TranslationRequest, TranslationStore, TranslatorId } from "../../translation/contracts";
import { isTooLong } from "./limits";
import { useMemory } from "./useMemory";

/** The sentences the balloon has to translate. */
export interface Asked {
  sentences: string[];
  from: string | null;
  to: string;
}

export interface Answer {
  /** What is translated so far. */
  text: string;
  pending: boolean;
  /** Why it stopped. */
  error: string | null;
  translator: TranslatorId | null;
  skipped: Translated["skipped"];
  retry(): void;
}

type Reply = Omit<Answer, "retry">;
type Store = Pick<TranslationStore, "translate">;

const NOTHING: Reply = { text: "", pending: false, error: null, translator: null, skipped: [] };

/** The translation of a text by the chosen translator. */
export function useAnswer(backend: Store, asked: Asked | null, chosen: TranslatorId): Answer {
  const translate = useMemory(backend, chosen);
  const [turn, setTurn] = useState(0);
  // The texts may come in a new array with the same sentences.
  const key = asked && JSON.stringify([chosen, asked.from, asked.to, asked.sentences]);
  const [shown, setShown] = useState<{ key: string; reply: Reply } | null>(null);
  const latest = useRef(asked);
  latest.current = asked;

  useEffect(() => {
    const wanted = latest.current;
    if (!key || !wanted) return;
    const { sentences, from, to } = wanted;
    let gone = false;
    const show = (reply: Reply) => !gone && setShown({ key, reply });
    if (isTooLong(sentences)) return void show({ ...NOTHING, error: "translation_too_long" });
    const step = (at: number, before: Reply) => {
      const text = sentences[at];
      if (gone || text === undefined) return;
      const request: TranslationRequest = { text, from, to, kind: "sentence" };
      const next = ({ text: translated, translator, skipped }: Translated) => {
        const reply = { text: [before.text, translated].filter(Boolean).join(blankOf(to)), pending: at + 1 < sentences.length, error: null, translator, skipped };
        show(reply);
        step(at + 1, reply);
      };
      translate(request, next, (error) => show({ ...before, pending: false, error }));
    };
    show({ ...NOTHING, pending: true });
    step(0, { ...NOTHING, pending: true });
    return () => {
      gone = true;
    };
  }, [key, turn, translate]);

  const reply = !key ? NOTHING : shown?.key === key ? shown.reply : { ...NOTHING, pending: true };
  const retry = useCallback(() => setTurn((current) => current + 1), []);
  return { ...reply, retry };
}

const blankOf = (language: string) => (/^(ja|zh)\b/i.test(language) ? "" : " ");
