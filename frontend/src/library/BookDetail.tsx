import type { BookSummary, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { BookCover } from "./BookCover";
import { BookProgress, BookTags, dateOf, lastRead } from "./BookMeta";
import { CloseIcon } from "./icons";

interface BookDetailProps {
  book: BookSummary;
  language: UiLanguage;
  t: Messages;
  onOpen: (book: BookSummary) => void;
  onRemove: (book: BookSummary) => void;
  onClose: () => void;
}

/** The chosen book, at the right of the shelf. Notes and the time left come with their own tasks. */
export function BookDetail({ book, language, t, onOpen, onRemove, onClose }: BookDetailProps) {
  return (
    <aside
      aria-label={t.details}
      className="flex w-72 shrink-0 flex-col gap-4 overflow-y-auto border-l border-base-300 bg-base-200 p-6"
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
      <div className="mx-auto w-36 shrink-0">
        <BookCover book={book} />
      </div>
      <div>
        <h2 className="text-lg leading-tight font-semibold wrap-anywhere">{book.title}</h2>
        <p className="mt-1 text-sm text-muted wrap-anywhere">{book.author ?? t.unknownAuthor}</p>
      </div>
      <BookTags book={book} language={language} />
      <BookProgress book={book} language={language} t={t} />
      <div className="text-xs text-muted">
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
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpen(book)}>
          {t.openInReader}
        </button>
        {[t.openCanvas, t.exportNotes].map((name) => (
          <button key={name} type="button" disabled title={t.comingSoon} className="btn btn-sm">
            {name}
          </button>
        ))}
        <button type="button" className="btn btn-ghost btn-sm text-error" onClick={() => onRemove(book)}>
          {t.removeBook}…
        </button>
      </div>
    </aside>
  );
}
