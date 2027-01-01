import { BookOpenIcon, ShapesIcon, Trash2Icon, UploadIcon, XIcon } from "lucide-react";
import { Button } from "../components/ui/button";
import { IconButton } from "../components/ui/icon-button";
import type { Backend, BookSummary, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { BookOcr, type OcrStore } from "../ocr/OcrNotice";
import { BookTimeLeft } from "../stats/TimeLeft";
import { BookCover } from "./BookCover";
import { BookProgress, BookTags, dateOf, lastRead } from "./BookMeta";

interface BookDetailProps {
  backend: Pick<Backend, "getReadingStats"> & OcrStore;
  book: BookSummary;
  language: UiLanguage;
  t: Messages;
  onOpen: (book: BookSummary) => void;
  onCanvas: (book: BookSummary) => void;
  onRemove: (book: BookSummary) => void;
  onExportNotes: (book: BookSummary) => void;
  onClose: () => void;
}

/** The chosen book, at the right of the shelf; over it in a narrow window. */
export function BookDetail({ backend, book, language, t, onOpen, onCanvas, onRemove, onExportNotes, onClose }: BookDetailProps) {
  return (
    <aside
      aria-label={t.details}
      className="flex w-76 shrink-0 flex-col gap-4 overflow-y-auto border-l border-border bg-card p-6 max-md:fixed max-md:inset-y-0 max-md:right-0 max-md:z-30"
    >
      <IconButton
        className="self-end"
        aria-label={t.close}
        onClick={onClose}
      >
        <XIcon />
      </IconButton>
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
      <BookOcr backend={backend} bookId={book.id} language={language} t={t} />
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
        <Button variant="default" size="default" className="text-sm" onClick={() => onOpen(book)}>
          <BookOpenIcon />
          {t.openInReader}
        </Button>
        <Button onClick={() => onCanvas(book)}>
          <ShapesIcon />
          {t.openCanvas}
        </Button>
        <Button onClick={() => onExportNotes(book)}>
          <UploadIcon />
          {t.exportNotes}…
        </Button>
        <Button variant="ghost" className="text-destructive" onClick={() => onRemove(book)}>
          <Trash2Icon />
          {t.removeBook}…
        </Button>
      </div>
    </aside>
  );
}
