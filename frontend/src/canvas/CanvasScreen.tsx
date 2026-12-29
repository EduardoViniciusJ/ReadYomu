import { ArrowLeftIcon, StickyNoteIcon } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import type { Backend, BookSummary } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { NotesPanel } from "../reader/annotations/NotesPanel";
import { useAnnotations } from "../reader/annotations/useAnnotations";
import type { BookPlace } from "../reader/types";
import type { BoardHandle } from "./Board";
import { CanvasPane } from "./CanvasPane";
import { useCanvas } from "./useCanvas";

interface CanvasScreenProps {
  backend: Backend;
  book: BookSummary;
  /** Opens the book there. */
  onGoTo: (book: BookSummary, place: Omit<BookPlace, "quote">) => void;
  onClose: () => void;
  t: Messages;
}

/** The board of a book opened from the library, with its notes at the right. The book stays closed. */
export function CanvasScreen({ backend, book, onGoTo, onClose, t }: CanvasScreenProps) {
  const [error, setError] = useState<MessageKey | null>(null);
  const failed = useCallback((reason: unknown) => setError(errorKey(reason)), []);
  const { highlights, notes, undoAiEdit } = useAnnotations(backend, book.id, failed);
  const state = useCanvas(backend, book.id, true, highlights, notes);
  const board = useRef<BoardHandle>(null);
  const [notesOpen, setNotesOpen] = useState(true);
  const goTo = useCallback((place: Omit<BookPlace, "quote">) => onGoTo(book, place), [book, onGoTo]);
  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border bg-card px-3">
        <Button variant="ghost" onClick={onClose}>
          <ArrowLeftIcon />
          {t.library}
        </Button>
        <h1 className="min-w-0 flex-1 truncate px-2 text-sm font-medium" title={book.title}>
          {book.title} <span className="text-muted-foreground">· {t.canvas}</span>
        </h1>
        <Button
          variant="ghost"
          chosen={notesOpen}
          aria-pressed={notesOpen}
          onClick={() => setNotesOpen(!notesOpen)}
        >
          <StickyNoteIcon />
          {t.tabNotes}
        </Button>
      </header>
      {error && (
        <p role="alert" className="px-6 py-2 text-sm text-destructive">
          {t[error]}
        </p>
      )}
      <div className="flex min-h-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col">
          <CanvasPane
            ref={board}
            state={state}
            store={backend}
            bookId={book.id}
            highlights={highlights}
            notes={notes}
            format={book.format}
            onGoTo={goTo}
            onOpenLink={(url) => void backend.openExternalLink(url).catch(failed)}
            t={t}
          />
        </main>
        {notesOpen && (
          <aside aria-label={t.tabNotes} className="w-90 shrink-0 overflow-y-auto border-l border-border bg-card p-3">
            <NotesPanel
              format={book.format}
              highlights={highlights}
              notes={notes}
              onGoTo={goTo}
              onExport={() => backend.exportNotesMarkdown(book.id)}
              onUndoAiEdit={undoAiEdit}
              onAddCard={state.canvas ? (source, at) => board.current?.addCard(source, at) : undefined}
              t={t}
            />
          </aside>
        )}
      </div>
    </div>
  );
}
