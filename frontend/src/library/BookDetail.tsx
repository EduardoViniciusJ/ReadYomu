import type { Backend, BookSummary, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { BookTimeLeft } from "../stats/TimeLeft";
import { BookCover } from "./BookCover";
import { BookProgress, BookTags, dateOf, lastRead } from "./BookMeta";
import { CanvasIcon } from "../reader/icons";
import { CloseIcon, ExportIcon, ReadingIcon, TrashIcon } from "./icons";

interface BookDetailProps {
  backend: Pick<Backend, "getReadingStats">;
  book: BookSummary;
  language: UiLanguage;
  t: Messages;
  onOpen: (book: BookSummary) => void;
  onCanvas: (book: BookSummary) => void;
  onRemove: (book: BookSummary) => void;
  onExportNotes: (book: BookSummary) => void;
  onClose: () => void;
}

/** The chosen book, at the right of the shelf. */
export function BookDetail({ backend, book, language, t, onOpen, onCanvas, onRemove, onExportNotes, onClose }: BookDetailProps) {
  return (
    <aside
      aria-label={t.details}
      className="flex w-76 shrink-0 flex-col gap-4 overflow-y-auto border-l border-border bg-card p-6"
    >
      <button
        type="button"
        className="btn btn-square btn-ghost btn-sm self-end"
        aria-label={t.close}
        title={t.close}
        onClick={onClose}
      >
        <CloseIcon />
      </button>
      <div className="mx-auto mb-2 w-36 shrink-0">
        <BookCover book={book} />
      </div>
      <div>
        <h2 className="text-xl leading-snug font-medium tracking-tight wrap-anywhere">{book.title}</h2>
        <p className="mt-1 text-sm text-muted-foreground wrap-anywhere">{book.author ?? t.unknownAuthor}</p>
      </div>
      <BookTags book={book} language={language} />
      <div className="flex flex-col gap-2">
        <BookProgress book={book} language={language} t={t} />
        {book.status === "reading" && <BookTimeLeft backend={backend} bookId={book.id} t={t} />}
      </div>
      <div className="flex flex-col gap-1 border-t border-border pt-4 text-xs text-muted-foreground">
        {book.pageCount !== null && (
          <p>
            {book.pageCount.toLocaleString(language)} {t.pages}
          </p>
        )}
        <p>{lastRead(book, language, t)}</p>
        <p>
          {t.importedOn} {dateOf(book.importedAt, language)}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <button type="button" className="btn btn-neutral text-sm" onClick={() => onOpen(book)}>
          <ReadingIcon />
          {t.openInReader}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => onCanvas(book)}>
          <CanvasIcon />
          {t.openCanvas}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => onExportNotes(book)}>
          <ExportIcon />
          {t.exportNotes}…
        </button>
        <button type="button" className="btn btn-ghost btn-sm text-destructive" onClick={() => onRemove(book)}>
          <TrashIcon />
          {t.removeBook}…
        </button>
      </div>
    </aside>
  );
}
