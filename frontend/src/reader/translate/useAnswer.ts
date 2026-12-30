import { useCallback, useEffect, useRef, useState } from "react";
import type { Translated, TranslationRequest, TranslationStore, TranslatorId, WordSenses } from "../../translation/contracts";

/** What the balloon has to translate. */
export interface Asked {
  sentences: string[];
  word: string | null;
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
  senses: WordSenses | null;
  retry(): void;
}

type Reply = Omit<Answer, "senses" | "retry">;
type Store = Pick<TranslationStore, "translate">;

/** Far beyond a paragraph: each sentence is a request. */
const MAX_UNITS = 3000;
const REMEMBERED = 200;
const NOTHING: Reply = { text: "", pending: false, error: null, translator: null, skipped: [] };

/** The translation of a text by the chosen translator, and the senses of its word. */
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
    if (sentences.reduce((sum, { length }) => sum + length, 0) > MAX_UNITS) return void show({ ...NOTHING, error: "translation_too_long" });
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
  // The other translators only have the word itself, which is wrong too often to pass for a sense.
  const hasSenses = chosen === "google" && reply.translator === chosen && !reply.pending && !reply.error;
  const senses = useSenses(translate, hasSenses ? asked : null);
  const retry = useCallback(() => setTurn((current) => current + 1), []);
  return { ...reply, senses, retry };
}

type Translate = (request: TranslationRequest, done: (answer: Translated) => void, failed: (code: string) => void) => void;

/** Asks each text once. What came from another translator than the chosen one is asked again. */
function useMemory(backend: Store, chosen: TranslatorId): Translate {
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

function useSenses(translate: Translate, asked: Asked | null): WordSenses | null {
  const { word = null, from = null, to = "" } = asked ?? {};
  const key = word && JSON.stringify([word, from, to]);
  const [shown, setShown] = useState<{ key: string; senses: WordSenses | null } | null>(null);
  useEffect(() => {
    if (!key || !word) return;
    let gone = false;
    const show = (senses: WordSenses | null) => !gone && setShown({ key, senses });
    translate({ text: word, from, to, kind: "word" }, (answer) => show(answer.senses), () => show(null));
    return () => {
      gone = true;
    };
  }, [key, word, from, to, translate]);
  return key && shown?.key === key ? shown.senses : null;
}

const blankOf = (language: string) => (/^(ja|zh)\b/i.test(language) ? "" : " ");

const codeOf = (reason: unknown) => {
  const code = (reason as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "unexpected";
};
