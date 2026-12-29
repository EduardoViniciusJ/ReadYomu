import { CheckIcon } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useState } from "react";
import { Button } from "../../components/ui/button";
import { Textarea } from "../../components/ui/input";
import type { Messages } from "../../i18n";
import { NOTE_KEYS, pressed } from "../../keys";

/** UTF-16 units, the same limit as Rust's. */
const MAX_NOTE = 10_000;

interface NoteFormProps {
  text: string;
  /** Saving it empty takes the note away. */
  canBeEmpty: boolean;
  onChanged: () => void;
  onSave: (text: string) => Promise<void>;
  onCancel: () => void;
  t: Messages;
}

/** Writes a note, in plain text. If it could not be saved, the text stays here. */
export function NoteForm({ text, canBeEmpty, onChanged, onSave, onCancel, t }: NoteFormProps) {
  const [draft, setDraft] = useState(text);
  const [initial] = useState(text);
  const [saving, setSaving] = useState(false);
  const ready = !saving && (canBeEmpty || draft.trim() !== "");
  const save = async () => {
    if (!ready) return;
    setSaving(true);
    await onSave(draft);
    setSaving(false);
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void save();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!pressed(NOTE_KEYS.save, event)) return;
    event.preventDefault();
    void save();
  };
  return (
    <form className="flex w-72 flex-col gap-2" onSubmit={onSubmit} data-unsaved={draft !== initial}>
      <Textarea
        autoFocus
        // The user goes on from the end of the text.
        onFocus={({ target }) => target.setSelectionRange(target.value.length, target.value.length)}
        aria-label={t.note}
        className="h-28 w-full resize-y"
        maxLength={MAX_NOTE}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          onChanged();
        }}
        onKeyDown={onKeyDown}
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          {t.cancel}
        </Button>
        <Button variant="default" type="submit" disabled={!ready} title={`${t.save} (Ctrl+Enter)`}>
          <CheckIcon />
          {t.save}
        </Button>
      </div>
    </form>
  );
}
