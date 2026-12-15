import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { useState } from "react";
import type { BookSummary } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";

interface RemoveDialogProps {
  book: BookSummary;
  t: Messages;
  remove: (bookId: string, keepNotes: boolean) => Promise<void>;
  onRemoved: () => void;
  onClose: () => void;
}

/** Asks before removing. Radix puts the first focus on Cancel. */
export function RemoveDialog({ book, t, remove, onRemoved, onClose }: RemoveDialogProps) {
  const [keepNotes, setKeepNotes] = useState(true);
  // Radix only gives the focus back to its own trigger, and this dialog has none.
  const [opener] = useState(() => document.activeElement);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await remove(book.id, keepNotes);
      onRemoved();
    } catch (reason) {
      setError(errorKey(reason));
      setBusy(false);
    }
  };

  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialog.Portal>
        {/* Not AlertDialog.Overlay: it locks the scroll with an injected <style>, which the CSP blocks. */}
        <div className="fixed inset-0 z-50 bg-black/60" />
        <AlertDialog.Content
          onCloseAutoFocus={() => opener instanceof HTMLElement && opener.focus()}
          className="fixed inset-0 z-50 m-auto flex h-fit w-[calc(100%-2rem)] max-w-md flex-col gap-4 rounded-box border border-base-300 bg-base-200 p-6 text-base-content shadow-lg"
        >
          <AlertDialog.Title className="text-lg font-semibold">{t.removeTitle}</AlertDialog.Title>
          <p className="line-clamp-2 font-medium">{book.title}</p>
          <AlertDialog.Description className="text-sm">{t.removeText}</AlertDialog.Description>
          <label className="flex cursor-pointer items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="checkbox checkbox-primary checkbox-sm"
              checked={keepNotes}
              disabled={busy}
              onChange={(event) => setKeepNotes(event.target.checked)}
            />
            <span>
              {t.keepNotes}
              <span className="block text-xs text-muted">{t.keepNotesHint}</span>
            </span>
          </label>
          {error && (
            <p role="alert" className="text-sm text-error">
              {t[error]}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <AlertDialog.Cancel disabled={busy} className="btn btn-sm">
              {t.cancel}
            </AlertDialog.Cancel>
            <button type="button" disabled={busy} className="btn btn-error btn-sm" onClick={() => void confirm()}>
              {t.removeBook}
            </button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
