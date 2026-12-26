import { UploadIcon } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import { Checkbox } from "../components/ui/checkbox";
import { Dialog, DIALOG_BOX } from "../components/ui/dialog";
import type { BookSummary, FolderExport } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { cn } from "../lib/utils";

interface ExportDialogProps {
  books: BookSummary[];
  t: Messages;
  /** Asks for the folder and writes the files; `null` when the user gave up. */
  exportTo: (bookIds: string[]) => Promise<FolderExport | null>;
  onClose: () => void;
}

/** Chooses the books whose notes go to a folder, then says what happened. */
export function ExportDialog({ books, t, exportTo, onClose }: ExportDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  // What was unchecked, so that everything starts chosen.
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<FolderExport | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  useEffect(() => {
    const element = dialog.current;
    // StrictMode runs this twice, and an open dialog cannot open again.
    if (element && !element.open) element.showModal();
  }, []);

  const chosen = books.filter(({ id }) => !left.has(id)).map(({ id }) => id);
  const toggle = (id: string) => {
    const next = new Set(left);
    if (!next.delete(id)) next.add(id);
    setLeft(next);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setDone(await exportTo(chosen));
    } catch (reason) {
      setError(errorKey(reason));
    }
    setBusy(false);
  };

  return (
    <Dialog ref={dialog} aria-labelledby="export-title" onClose={onClose}>
      <form className={cn(DIALOG_BOX, "flex flex-col gap-4 p-6")} onSubmit={(event) => void submit(event)}>
        <h2 id="export-title" className="text-lg font-semibold tracking-tight">
          {t.exportNotes}
        </h2>
        {done ? (
          <Summary done={done} t={t} />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{books.length > 0 ? t.exportHint : t.emptyTitle}</p>
            {books.length > 0 && (
              <>
                <div className="flex gap-2">
                  <Button variant="ghost" size="xs" onClick={() => setLeft(new Set())}>
                    {t.selectAll}
                  </Button>
                  <Button variant="ghost" size="xs" onClick={() => setLeft(new Set(books.map(({ id }) => id)))}>
                    {t.selectNone}
                  </Button>
                </div>
                <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto">
                  {books.map((book) => (
                    <li key={book.id}>
                      <label className="flex items-center gap-3 text-sm">
                        <Checkbox checked={!left.has(book.id)} onChange={() => toggle(book.id)} />
                        <span className="min-w-0 break-words">{book.title}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t[error]}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => dialog.current?.close()}>
            {done ? t.close : t.cancel}
          </Button>
          {!done && (
            <Button variant="default" type="submit" disabled={busy || chosen.length === 0}>
              <UploadIcon />
              {t.chooseFolder}…
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

function Summary({ done, t }: { done: FolderExport; t: Messages }) {
  return (
    <div role="status" className="flex flex-col gap-2 text-sm">
      <p>
        {t.exportWritten} <strong>{done.written}</strong>
      </p>
      {done.empty > 0 && (
        <p>
          {t.exportEmpty} <strong>{done.empty}</strong>
        </p>
      )}
      <Names title={t.exportEdited} names={done.edited} />
      <Names title={t.exportFailed} names={done.failed} />
    </div>
  );
}

function Names({ title, names }: { title: string; names: string[] }) {
  if (names.length === 0) return null;
  return (
    <div>
      <p>{title}</p>
      <ul className="max-h-32 list-disc overflow-y-auto pl-5 break-words text-muted-foreground">
        {names.map((name, index) => (
          <li key={index}>{name}</li>
        ))}
      </ul>
    </div>
  );
}
