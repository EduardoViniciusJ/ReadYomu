import type { NotePlace } from "../../contracts";
import type { Messages } from "../../i18n";
import type { WordSenses } from "../../translation/contracts";
import { SaveWordButton } from "../vocabulary/SaveWordButton";
import type { SaveWord as Save } from "../vocabulary/useSaveWord";

interface SaveWordProps {
  word: string;
  sentence: string;
  /** What each dictionary says of it. */
  found: WordSenses[];
  /** Its translation, when none of them has it. Never by the model, which gets a word alone wrong too often. */
  alone: string | null;
  place: () => NotePlace | null;
  saveWord: Save;
  t: Messages;
}

/** Keeps the word of the balloon, with its sentence, its sense and its place. */
export function SaveWord({ word, sentence, found, alone, place, saveWord, t }: SaveWordProps) {
  const at = place();
  if (!at) return null;
  return <SaveWordButton word={() => ({ word, sentence, translation: senseOf(found) ?? alone, place: at })} saveWord={saveWord} t={t} />;
}

/** The sense the source points out or, without one, the first. */
function senseOf(found: WordSenses[]): string | null {
  for (const { chosen, entries } of found) {
    if (chosen) return entries[chosen.entry]?.senses[chosen.sense]?.text ?? null;
  }
  const [first] = found.flatMap(({ entries }) => entries.flatMap(({ senses }) => senses));
  return first?.text ?? null;
}
