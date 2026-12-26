import { PlayIcon } from "lucide-react";
import { Button } from "../components/ui/button";
import { Progress } from "../components/ui/progress";
import type { BookSummary, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { BookCover } from "./BookCover";

interface ContinueReadingProps {
  book: BookSummary;
  /** Opens it where the reading stopped. */
  onOpen: (book: BookSummary) => void;
  language: UiLanguage;
  t: Messages;
}

/** The last book open and not finished, at the top of the library. */
export function ContinueReading({ book, onOpen, language, t }: ContinueReadingProps) {
  const percent = new Intl.NumberFormat(language, { style: "percent" }).format(book.progress);
  return (
    <section aria-label={t.continueReading} className="slip mx-6 mb-4 flex shrink-0 items-center gap-4 p-3 pr-4">
      <div className="w-12 shrink-0">
        <BookCover book={book} blank />
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="text-xs font-medium text-muted-foreground">{t.continueReading}</h2>
        <p className="truncate font-medium" title={book.title}>
          {book.title}
        </p>
        {book.author && <p className="truncate text-sm text-muted-foreground">{book.author}</p>}
        <div className="mt-1.5 flex max-w-md items-center gap-2 text-xs text-muted-foreground tabular-nums">
          <Progress className="min-w-4 flex-1" aria-label={t.progress} value={book.progress} max={1} />
          <span>{percent}</span>
        </div>
      </div>
      <Button variant="default" size="default" className="shrink-0" aria-label={`${t.continueButton}: ${book.title}`} onClick={() => onOpen(book)}>
        <PlayIcon />
        {t.continueButton}
      </Button>
    </section>
  );
}
