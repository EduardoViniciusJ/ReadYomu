import { BookOpenIcon, CheckIcon, PencilIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "../components/ui/button";
import { Input, Textarea } from "../components/ui/input";
import type { Messages } from "../i18n";
import type { VocabWord } from "./contracts";

export interface WordActions {
  /** Resolves to false when it was not saved. */
  onEdit(word: VocabWord, translation: string, sentence: string): Promise<boolean>;
  onLearned(word: VocabWord, learned: boolean): void;
  onDelete(word: VocabWord): void;
  onGo(word: VocabWord): void;
}

interface Props {
  word: VocabWord;
  /** The name of its language; empty when not known. */
  language: string;
  actions: WordActions;
  t: Messages;
}

export function WordRow({ word, language, actions, t }: Props) {
  const [editing, setEditing] = useState(false);
  const from = [word.bookTitle, language, word.learned ? t.wordLearned : ""].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-border p-4" aria-label={word.word}>
      <p className="flex flex-wrap items-baseline gap-x-3 wrap-anywhere">
        <strong lang={word.language || undefined} className="text-base font-semibold">
          {word.word}
        </strong>
        {!editing && <span className="text-sm">{word.translation || <em className="text-muted-foreground">{t.wordNoTranslation}</em>}</span>}
      </p>
      {editing ? (
        <EditForm word={word} save={actions.onEdit} onClose={() => setEditing(false)} t={t} />
      ) : (
        <>
          {word.sentence && (
            <p lang={word.language || undefined} className="text-sm text-muted-foreground wrap-anywhere">
              {word.sentence}
            </p>
          )}
          <p className="text-xs text-muted-foreground">{from}</p>
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="ghost" onClick={() => actions.onLearned(word, !word.learned)}>
              {word.learned ? <RotateCcwIcon /> : <CheckIcon />}
              {word.learned ? t.wordStudyAgain : t.wordLearn}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              <PencilIcon />
              {t.wordEdit}
            </Button>
            {word.bookId && (
              <Button size="sm" variant="ghost" onClick={() => actions.onGo(word)}>
                <BookOpenIcon />
                {t.goToPassage}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => actions.onDelete(word)}>
              <Trash2Icon />
              {t.delete}
            </Button>
          </div>
        </>
      )}
    </li>
  );
}

function EditForm({ word, save, onClose, t }: { word: VocabWord; save: WordActions["onEdit"]; onClose: () => void; t: Messages }) {
  const [translation, setTranslation] = useState(word.translation);
  const [sentence, setSentence] = useState(word.sentence);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await save(word, translation, sentence)) onClose();
  };
  return (
    <form className="flex flex-col gap-2" onSubmit={(event) => void submit(event)} onKeyDown={(event) => event.key === "Escape" && onClose()}>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {t.wordTranslationField}
        <Input autoFocus maxLength={1000} value={translation} onChange={(event) => setTranslation(event.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {t.wordSentenceField}
        <Textarea rows={3} maxLength={1000} value={sentence} onChange={(event) => setSentence(event.target.value)} />
      </label>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" onClick={onClose}>
          {t.cancel}
        </Button>
        <Button type="submit" size="sm" variant="default">
          {t.save}
        </Button>
      </div>
    </form>
  );
}
