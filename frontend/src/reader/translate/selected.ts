import { sentencesIn } from "../speech/sentences";
import { primaryLanguage } from "../speech/voices";
import type { BookSelection } from "../types";
import { isTooLong, MAX_UNITS } from "./limits";
import { wordAt } from "./wordAt";

/** What there is to translate in a selection. */
export interface Selected {
  sentences: string[];
  /** Only when nothing else is selected; `sentences` has the one around it. */
  word: string | null;
}

export function selectedText({ text, lines = text, sentence }: BookSelection, from: string | null): Selected {
  const sentences = sentencesIn(lines, from);
  const [only = ""] = sentences;
  const isWord = sentences.length === 1 && wordAt(only, 0, from)?.[1] === only.length;
  return isWord ? { sentences: [sentence?.() || only], word: only } : { sentences, word: null };
}

export function isSameLanguage(from: string | null, to: string): boolean {
  if (from === null || primaryLanguage(from) !== primaryLanguage(to)) return false;
  // Chinese is written in two ways, and there is a translation from one to the other.
  return primaryLanguage(to) !== "zh" || isTraditional(from) === isTraditional(to);
}

const isTraditional = (tag: string) => /[-_](hant|tw|hk|mo)\b/i.test(tag);

/** A row of asterisks, for one, has nothing to translate. */
export const hasWords = (text: string) => /[\p{L}\p{N}]/u.test(text);

/** Whether the translation of a selection shows without anyone asking. */
export function translatesItself({ text, lines = text }: BookSelection, { hover, from, to }: { hover: boolean; from: string | null; to: string }): boolean {
  if (!hover || isSameLanguage(from, to) || !hasWords(text)) return false;
  // Before cutting a whole chapter in sentences.
  return text.length <= MAX_UNITS && !isTooLong(sentencesIn(lines, from));
}
