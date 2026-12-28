import { StickyNoteIcon } from "lucide-react";
import { Button } from "../../components/ui/button";
import { Textarea } from "../../components/ui/input";
import type { Messages } from "../../i18n";
import type { Notebook } from "./useNotebook";

/** The same limit Rust checks, in UTF-16 units. */
const MAX_LENGTH = 100_000;

/** A free text about the book, saved on its own. */
export function NotebookPanel({ notebook, onAllNotes, t }: { notebook: Notebook; onAllNotes: () => void; t: Messages }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <Textarea
        aria-label={t.tabNotebook}
        placeholder={t.notebookPlaceholder}
        className="min-h-0 w-full flex-1 resize-none"
        maxLength={MAX_LENGTH}
        disabled={notebook.text === null}
        value={notebook.text ?? ""}
        onChange={(event) => notebook.change(event.target.value)}
        onBlur={notebook.flush}
      />
      <Button variant="ghost" className="self-start" onClick={onAllNotes}>
        <StickyNoteIcon />
        {t.allNotes}
      </Button>
    </div>
  );
}
