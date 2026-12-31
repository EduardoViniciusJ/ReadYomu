import { Progress } from "../components/ui/progress";
import type { BookSummary, ReadingTime, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { duration } from "../stats/days";
import { useSecondsLeft } from "../stats/TimeLeft";
import { BookCover } from "./BookCover";
import { FormatTag, percentOf } from "./BookMeta";

interface ContinueReadingProps {
  backend: Pick<ReadingTime, "getReadingStats">;
  /** At most three, the last opened first. */
  books: BookSummary[];
  /** Opens it where the reading stopped. */
  onOpen: (book: BookSummary) => void;
  language: UiLanguage;
  t: Messages;
}

/** The books in progress, at the top of the library. One or two keep the size of three. */
export function ContinueReading({ backend, books, onOpen, language, t }: ContinueReadingProps) {
  const left = useSecondsLeft(backend);
  return (
    <section aria-label={t.continueReading} className="@container mb-10">
      <h2 className="mb-3 text-lg font-semibold tracking-tight">{t.continueReading}</h2>
      <ul className="grid grid-cols-3 gap-5 @3xl:gap-7">
        {books.map((book) => (
          <li key={book.id} className="min-w-0">
            <InProgress book={book} secondsLeft={left?.get(book.id)} onOpen={() => onOpen(book)} language={language} t={t} />
          </li>
        ))}
      </ul>
    </section>
  );
}

interface InProgressProps extends Pick<ContinueReadingProps, "language" | "t"> {
  book: BookSummary;
  /** `undefined` while there is too little reading to tell: then nothing is said. */
  secondsLeft: number | undefined;
  onOpen: () => void;
}

function InProgress({ book, secondsLeft, onOpen, language, t }: InProgressProps) {
  const percent = percentOf(book, language);
  const time = secondsLeft === undefined ? null : `${t.timeLeftShort} ${duration(Math.max(secondsLeft, 60))}`;
  return (
    <button
      type="button"
      title={book.title}
      aria-label={[`${t.continueButton}: ${book.title}`, book.format.toUpperCase(), percent, time].filter(Boolean).join(", ")}
      onClick={onOpen}
      className="group/book flex w-full cursor-pointer items-start gap-3 rounded-md text-left @3xl:items-center @3xl:gap-3.5"
    >
      <div className="book-cover relative w-14 shrink-0 @3xl:w-22">
        <BookCover book={book} blank />
        <FormatTag book={book} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold @3xl:text-[0.9375rem]">{book.title}</p>
        <p className="truncate text-sm text-muted-foreground">{book.author ?? t.unknownAuthor}</p>
        <Progress className="mt-2.5 mb-1.5 block w-full" aria-hidden="true" value={book.progress} max={1} />
        <div className="flex flex-wrap justify-between gap-x-2 text-xs text-muted-foreground tabular-nums">
          <span>{percent}</span>
          {time && <span className="truncate">{time}</span>}
        </div>
      </div>
    </button>
  );
}
