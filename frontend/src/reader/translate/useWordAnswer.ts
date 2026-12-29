import { useEffect, useMemo, useState } from "react";
import type { DictionaryStore, Translated, TranslationStore, TranslatorId, WordSenses } from "../../translation/contracts";
import { hasMeaning, saysSomething } from "./shownSenses";
import { type Translate, useMemory } from "./useMemory";
import { useWordSenses } from "./useWordSenses";

export interface AskedWord {
  word: string;
  from: string | null;
  to: string;
}

export interface WordAnswer {
  /** `looking` in the dictionaries of the computer takes no time; `waiting` for the internet does. */
  state: "looking" | "waiting" | "known" | "unknown";
  /** What each source says of it, the one to show first. */
  found: WordSenses[];
  /** Its translation, when nobody has its senses. */
  alone: string | null;
  /** Who answered, and who failed before, when it is worth telling. */
  translator: TranslatorId | null;
  skipped: Translated["skipped"];
  /** How a word of another writing is read, when the translator tells. */
  pronunciation?: string;
}

export type WordStore = Pick<TranslationStore, "translate"> & Pick<DictionaryStore, "lookUpWord">;

const NONE: WordSenses[] = [];
const NOTHING = { found: NONE, alone: null, translator: null, skipped: [] };

/** What is known of a word by itself. `unknown`: only its sentence can be translated. */
export function useWordAnswer(backend: WordStore, asked: AskedWord | null, chosen: TranslatorId): WordAnswer {
  const { word = "", from = null, to = "" } = asked ?? {};
  const heard = useWordSenses(backend, asked && from ? { word, from, to, translation: null } : null);
  // Without the language of the book there is no dictionary to ask.
  const listed = useMemo(() => (from === null ? NONE : (heard?.filter(saysSomething) ?? null)), [from, heard]);
  // Of the online ones, only this one has senses: a word that is in a dictionary is not sent to the others.
  const isOnline = asked !== null && (chosen === "google" || (chosen === "bing" && listed?.some(hasMeaning) === false));
  const reply = useOnline(useMemory(backend, chosen), isOnline ? asked : null, chosen);

  if (!asked || !listed) return { ...NOTHING, state: "looking" };
  if (isOnline && !reply) return { ...NOTHING, state: "waiting" };
  const answer = reply?.answer;
  const senses = answer?.senses && saysSomething(answer.senses) ? [answer.senses] : NONE;
  const found = [...senses, ...listed];
  // The model gets a word alone wrong too often.
  const isKnown = found.some(hasMeaning);
  const alone = !isKnown && answer && answer.translator !== "offline" ? answer.text : null;
  // The dictionaries of the computer stand in for the internet, not for another translator.
  const isTold = senses.length > 0 || alone || answer?.translator === "offline";
  const { translator, skipped } = answer && isTold ? answer : NOTHING;
  // It helps even when the meanings shown are of a dictionary of the computer.
  const pronunciation = answer?.pronunciation;
  return { state: isKnown || alone ? "known" : "unknown", found, alone, translator, skipped, ...(pronunciation && { pronunciation }) };
}

/** The answer to a word; null while it did not come. A failure has no answer. */
function useOnline(translate: Translate, asked: AskedWord | null, chosen: TranslatorId): { answer: Translated | null } | null {
  const { word = "", from = null, to = "" } = asked ?? {};
  const key = asked && JSON.stringify([chosen, word, from, to]);
  const [heard, setHeard] = useState<{ key: string; answer: Translated | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let gone = false;
    const show = (answer: Translated | null) => !gone && setHeard({ key, answer });
    translate({ text: word, from, to, kind: "word" }, show, () => show(null));
    return () => {
      gone = true;
    };
  }, [key, word, from, to, translate]);
  return key && heard?.key === key ? heard : null;
}
