import { BookmarkIcon, BookOpenIcon, CircleCheckIcon } from "lucide-react";
import { Badge } from "../components/ui/badge";
import { Progress } from "../components/ui/progress";
import type { BookStatus, BookSummary, UiLanguage } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import { cn } from "../lib/utils";
import { languageName } from "./query";

const STATUS: Record<BookStatus, { name: MessageKey; Icon: typeof BookOpenIcon }> = {
  reading: { name: "statusReading", Icon: BookOpenIcon },
  unread: { name: "statusUnread", Icon: BookmarkIcon },
  finished: { name: "statusFinished", Icon: CircleCheckIcon },
};

export interface BookProps {
  book: BookSummary;
  language: UiLanguage;
  t: Messages;
}

export function percentOf({ progress }: BookSummary, language: UiLanguage): string {
  return new Intl.NumberFormat(language, { style: "percent" }).format(progress);
}

/** Status in words and icon; a book in progress also shows how far it is. */
export function BookProgress({ book, language, t }: BookProps) {
  const { name, Icon } = STATUS[book.status];
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Icon className={book.status === "finished" ? "text-success" : undefined} />
      <span className="whitespace-nowrap">{t[name]}</span>
      {book.status === "reading" && (
        <>
          <Progress
            className="min-w-4 flex-1"
            aria-label={t.progress}
            value={book.progress}
            max={1}
          />
          <span>{percentOf(book, language)}</span>
        </>
      )}
    </div>
  );
}

/** One short line under a cover: "62% lido", "Terminado" or "Não começou". */
export function ReadSoFar({ book, language, t }: BookProps) {
  return (
    <p className="flex items-center gap-1 text-xs text-muted-foreground">
      {book.status === "finished" && <CircleCheckIcon className="size-3.5 text-success" />}
      {book.status === "reading" ? `${percentOf(book, language)} ${t.read}` : t[STATUS[book.status].name]}
    </p>
  );
}

export function lastRead({ lastOpenedAt }: BookSummary, language: UiLanguage, t: Messages): string {
  return lastOpenedAt === null ? t.neverOpened : `${t.lastRead} ${dateOf(lastOpenedAt, language)}`;
}

export function dateOf(time: number, language: UiLanguage): string {
  return new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(time);
}

/** "PDF", "EPUB" or "TXT", in the corner of every cover. The parent is `relative`. */
export function FormatTag({ book, id }: { book: BookSummary; id?: string }) {
  return (
    <span id={id} className="absolute bottom-1.5 left-1.5 rounded-sm border border-(--cover-line) bg-card px-1.5 text-xs font-semibold text-card-foreground">
      {book.format.toUpperCase()}
    </span>
  );
}

interface BookTagsProps extends Omit<BookProps, "t"> {
  /** Of the format, for what is described by it. */
  formatId?: string;
  /** For the tag of the language, which goes first when there is no room. */
  languageClass?: string;
}

export function BookTags({ book, language, formatId, languageClass }: BookTagsProps) {
  return (
    <div className="flex min-w-0 gap-1">
      <Badge id={formatId}>{book.format.toUpperCase()}</Badge>
      {book.language && (
        <Badge className={cn("min-w-0 shrink", languageClass)}>
          <span className="truncate">{languageName(book.language, language)}</span>
        </Badge>
      )}
    </div>
  );
}
