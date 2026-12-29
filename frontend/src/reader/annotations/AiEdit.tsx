import { Undo2Icon } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/ui/button";
import type { AiEdit } from "../../contracts";
import type { Messages } from "../../i18n";
import { ConfirmDialog } from "../../library/ConfirmDialog";
import { COLORS } from "./colors";
import type { UndoAnswer } from "./useAnnotations";

interface UndoAiEditProps {
  edit: AiEdit;
  /** What tells the note or the highlight from the others. */
  text: string;
  /** When it fails, the caller says why. */
  onUndo: (editId: number, confirmed: boolean) => Promise<UndoAnswer>;
  t: Messages;
}

/** Undoes the last edit of the AI. If the user changed the same thing after, it asks first. */
export function UndoAiEdit({ edit, text, onUndo, t }: UndoAiEditProps) {
  /** The edit of the question: the AI may make another while it is open. */
  const [asked, setAsked] = useState<AiEdit | null>(null);
  const [busy, setBusy] = useState(false);
  const undo = async (which: AiEdit, confirmed: boolean) => {
    setBusy(true);
    const answer = await onUndo(which.id, confirmed);
    setBusy(false);
    // Rust knew of a change that this screen did not.
    setAsked(answer === "changed" ? which : null);
  };
  return (
    <div className="flex w-full justify-end">
      <Button
        variant="ghost"
        size="xs"
        disabled={busy}
        aria-label={`${t.undoAiEdit}: ${text.slice(0, 60)}`}
        onKeyDown={(event) => event.repeat && event.preventDefault()}
        onClick={(event) => {
          // The rest of a double click: the button may already be of the edit before.
          if (event.detail > 1) return;
          if (edit.changedSince) setAsked(edit);
          else void undo(edit, false);
        }}
      >
        <Undo2Icon className="size-3.5" />
        {t.undo}
      </Button>
      {asked && (
        <ConfirmDialog
          title={t.undoAiEditTitle}
          name={text}
          text={t.undoAiEditText}
          action={t.undo}
          t={t}
          onConfirm={() => undo(asked, true)}
          onClose={() => setAsked(null)}
        >
          <ComesBack edit={asked} t={t} />
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Only what the edit changed. */
function ComesBack({ edit: { oldText, oldColor }, t }: { edit: AiEdit; t: Messages }) {
  const color = COLORS.find((each) => each.color === oldColor);
  return (
    <div className="flex flex-col gap-2 text-sm">
      {color && (
        <span className="flex items-center gap-2">
          <span aria-hidden className="swatch" data-color={color.color} />
          {t[color.name]}
        </span>
      )}
      {oldText !== undefined && (
        <p className="max-h-60 overflow-y-auto rounded-md border border-border bg-card p-3 break-words whitespace-pre-wrap">{oldText ?? t.undoToNoNote}</p>
      )}
    </div>
  );
}
