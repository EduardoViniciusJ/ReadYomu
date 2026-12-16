import type { BookStatus, BookSummary, UiLanguage } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import { FinishedIcon, ReadingIcon, UnreadIcon } from "./icons";
import { languageName } from "./query";

const STATUS: Record<BookStatus, { name: MessageKey; Icon: typeof ReadingIcon }> = {
  reading: { name: "statusReading", Icon: ReadingIcon },
  unread: { name: "statusUnread", Icon: UnreadIcon },
  finished: { name: "statusFinished", Icon: FinishedIcon },
};

export interface BookProps {
  book: BookSummary;
  language: UiLanguage;
  t: Messages;
}

/** Status in words and icon; a book in progress also shows how far it is. */
export function BookProgress({ book, language, t }: BookProps) {
  const { name, Icon } = STATUS[book.status];
  const percent = new Intl.NumberFormat(language, { style: "percent" }).format(book.progress);
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted">
      <Icon />
      <span className="whitespace-nowrap">{t[name]}</span>
      {book.status === "reading" && (
        <>
          <progress
            className="progress progress-primary h-1.5 min-w-4 flex-1"
            aria-label={t.progress}
            value={book.progress}
            max={1}
          />
          <span>{percent}</span>
        </>
      )}
    </div>
  );
}

export function lastRead({ lastOpenedAt }: BookSummary, language: UiLanguage, t: Messages): string {
  return lastOpenedAt === null ? t.neverOpened : `${t.lastRead} ${dateOf(lastOpenedAt, language)}`;
}

export function dateOf(time: number, language: UiLanguage): string {
  return new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(time);
}

export function BookTags({ book, language }: Omit<BookProps, "t">) {
  return (
    <div className="flex min-w-0 gap-1">
      <span className="badge badge-sm shrink-0 border-base-300 bg-transparent uppercase">{book.format}</span>
      {book.language && (
        <span className="badge badge-sm min-w-0 shrink border-base-300 bg-transparent">
          <span className="truncate">{languageName(book.language, language)}</span>
        </span>
      )}
    </div>
  );
}
