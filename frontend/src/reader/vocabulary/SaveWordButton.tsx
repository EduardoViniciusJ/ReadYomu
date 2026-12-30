import { BookmarkPlusIcon } from "lucide-react";
import { Button } from "../../components/ui/button";
import type { Messages } from "../../i18n";
import type { NewVocabWord } from "../../vocabulary/contracts";
import { Action } from "../annotations/menus";
import { type SaveWord, useSaveWord } from "./useSaveWord";

interface Props {
  word: () => NewVocabWord;
  saveWord: SaveWord;
  t: Messages;
}

/** "Save word", in the menu of the selected text, and what came of it. */
export function SaveWordButton({ word, saveWord, t }: Props) {
  const { state, save, replace } = useSaveWord(saveWord);
  if (state.kind === "saved" || state.kind === "already") {
    return (
      <p role="status" className="px-2 text-xs">
        {state.kind === "saved" ? t.wordSaved : t.wordAlreadySaved}
      </p>
    );
  }
  if (state.kind === "ask") {
    return (
      <div role="group" aria-label={t.wordOtherSentence} className="flex basis-full flex-wrap items-center justify-end gap-2 px-2 text-xs">
        <p role="status">{t.wordOtherSentence}</p>
        <Button size="sm" variant="outline" onClick={() => void replace(state.word)}>
          {t.wordReplaceSentence}
        </Button>
      </div>
    );
  }
  return (
    <>
      <Action icon={<BookmarkPlusIcon />} label={t.saveWordShort} name={t.saveWord} title={t.saveWord} onClick={() => void save(word())} />
      {state.kind === "failed" && (
        <p role="alert" className="basis-full px-2 text-xs text-destructive">
          {t[state.error]}
        </p>
      )}
    </>
  );
}
