import { useState } from "react";
import type { BookSummary } from "../contracts";
import type { Messages } from "../i18n";
import { ConfirmDialog } from "./ConfirmDialog";

interface RemoveDialogProps {
  book: BookSummary;
  t: Messages;
  remove: (bookId: string, keepNotes: boolean) => Promise<void>;
  onRemoved: () => void;
  onClose: () => void;
}

/** Asks before removing a book. */
export function RemoveDialog({ book, t, remove, onRemoved, onClose }: RemoveDialogProps) {
  const [keepNotes, setKeepNotes] = useState(true);
  const confirm = async () => {
    await remove(book.id, keepNotes);
    onRemoved();
  };
  return (
    <ConfirmDialog
      title={t.removeTitle}
      name={book.title}
      text={t.removeText}
      action={t.removeBook}
      t={t}
      onConfirm={confirm}
      onClose={onClose}
    >
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="checkbox checkbox-primary checkbox-sm"
          checked={keepNotes}
          onChange={(event) => setKeepNotes(event.target.checked)}
        />
        <span>
          {t.keepNotes}
          <span className="block text-xs text-muted-foreground">{t.keepNotesHint}</span>
        </span>
      </label>
    </ConfirmDialog>
  );
}
