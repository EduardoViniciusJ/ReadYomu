import type { NotePlace } from "../../contracts";
import type { Messages } from "../../i18n";
import type { WordSenses } from "../../translation/contracts";
import { SaveWordButton } from "../vocabulary/SaveWordButton";
import type { SaveWord as Save } from "../vocabulary/useSaveWord";

interface SaveWordProps {
  word: string;
  sentence: string;
  senses: WordSenses | null;
  place: () => NotePlace | null;
  saveWord: Save;
  t: Messages;
}

/** Keeps the word of the balloon, with its sentence, its sense and its place. */
export function SaveWord({ word, sentence, senses, place, saveWord, t }: SaveWordProps) {
  const at = place();
  if (!at) return null;
  return <SaveWordButton word={() => ({ word, sentence, translation: senseOf(senses), place: at })} saveWord={saveWord} t={t} />;
}

/** The sense the source points out or, without one, the first. Never the word alone by the model. */
function senseOf(senses: WordSenses | null): string | null {
  const { entry = 0, sense = 0 } = senses?.chosen ?? {};
  return senses?.entries[entry]?.senses[sense]?.text ?? null;
}
