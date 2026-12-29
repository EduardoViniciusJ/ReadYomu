import { useState } from "react";
import { errorKey } from "../../errors";
import type { MessageKey } from "../../i18n";
import type { NewVocabWord, SavedWord } from "../../vocabulary/contracts";

export type SaveWord = (word: NewVocabWord, replace: boolean) => Promise<SavedWord>;

export type SaveState =
  | { kind: "idle" | "saving" | "saved" | "already" }
  /** Saved before with another sentence: the user says whether to replace it. */
  | { kind: "ask"; word: NewVocabWord }
  | { kind: "failed"; error: MessageKey };

/** Saving one word, from the menu of the selection or from the translation balloon. */
export function useSaveWord(saveWord: SaveWord) {
  const [state, setState] = useState<SaveState>({ kind: "idle" });
  const run = async (word: NewVocabWord, replace: boolean) => {
    setState({ kind: "saving" });
    try {
      const answer = await saveWord(word, replace);
      if (answer.status !== "exists") setState({ kind: "saved" });
      else if (word.sentence && answer.word.sentence !== collapsed(word.sentence)) setState({ kind: "ask", word });
      else setState({ kind: "already" });
    } catch (error) {
      setState({ kind: "failed", error: errorKey(error) });
    }
  };
  return { state, save: (word: NewVocabWord) => run(word, false), replace: (word: NewVocabWord) => run(word, true) };
}

/** What Rust leaves out of a sentence: what does not show, except the joiners of letters. */
const HIDDEN = /(?![\u200C\u200D\uFE0E\uFE0F])[\p{Cc}\p{Default_Ignorable_Code_Point}\u2800\uFFF9-\uFFFB\u{13430}-\u{1343F}]/gu;

/** As Rust keeps a sentence. */
const collapsed = (text: string) =>
  text
    .split(/[^\S\uFEFF]+/)
    .map((word) => word.replace(HIDDEN, ""))
    .filter(Boolean)
    .join(" ");
