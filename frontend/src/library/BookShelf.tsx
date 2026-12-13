import { useLayoutEffect, useRef } from "react";
import type { BookSummary, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { BookCover } from "./BookCover";
import { type BookProps, BookProgress, BookTags } from "./BookMeta";
import type { Query } from "./query";
import { useWidth } from "./useWidth";
import { VirtualRows } from "./VirtualRows";

export type CoverSize = "small" | "medium" | "large";
export interface View {
  layout: "grid" | "list";
  coverSize: CoverSize;
}

// In pixels; they match the classes below.
const MIN_COVER_WIDTH: Record<CoverSize, number> = { small: 120, medium: 168, large: 216 };
const CAPTION_HEIGHT = 136;
const GAP = 24;
const LIST_ROW_HEIGHT = 88;
const PADDING = 24;

interface BookShelfProps {
  books: BookSummary[];
  query: Query;
  view: View;
  language: UiLanguage;
  t: Messages;
}

/** The books, as a grid of covers or as a list. */
export function BookShelf({ books, query, view, language, t }: BookShelfProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const width = useWidth(scroller) - 2 * PADDING;
  const grid = view.layout === "grid";
  const { columns, cover } = grid ? gridOf(width, MIN_COVER_WIDTH[view.coverSize]) : { columns: 1, cover: 0 };

  // A new search or layout starts from the top.
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [query, view]);

  const item = (index: number) => {
    const book = books[index];
    if (!book) return null;
    return (
      <div key={book.id} role="listitem" aria-setsize={books.length} aria-posinset={index + 1} className="min-w-0">
        {grid ? <Card book={book} language={language} t={t} /> : <Line book={book} language={language} t={t} />}
      </div>
    );
  };

  // Focusable, so the arrow and page keys scroll it.
  return (
    <div
      ref={scroller}
      tabIndex={0}
      role="region"
      aria-label={t.books}
      className="min-h-0 flex-1 overflow-y-auto p-6 -outline-offset-2"
    >
      <VirtualRows
        scroller={scroller}
        label={t.books}
        count={Math.ceil(books.length / columns)}
        rowHeight={grid ? cover * 1.5 + CAPTION_HEIGHT : LIST_ROW_HEIGHT}
      >
        {(row) => (
          <div
            role="presentation"
            className={grid ? "grid gap-6" : undefined}
            style={grid ? { gridTemplateColumns: `repeat(${columns}, ${cover}px)` } : undefined}
          >
            {Array.from({ length: columns }, (_, column) => item(row * columns + column))}
          </div>
        )}
      </VirtualRows>
    </div>
  );
}

/** As many covers as fit, then a little wider to fill the row. */
function gridOf(width: number, minCover: number) {
  const columns = Math.max(1, Math.floor((width + GAP) / (minCover + GAP)));
  const fill = Math.floor((width - GAP * (columns - 1)) / columns);
  return { columns, cover: Math.max(minCover, Math.min(fill, minCover * 1.4)) };
}

function Card({ book, language, t }: BookProps) {
  return (
    <>
      <BookCover book={book} />
      <p className="mt-3 mb-0.5 line-clamp-2 text-sm leading-tight font-medium" title={book.title}>
        {book.title}
      </p>
      <p className="mb-1.5 truncate text-xs text-muted">{book.author ?? t.unknownAuthor}</p>
      <BookTags book={book} language={language} />
      <div className="mt-1.5">
        <BookProgress book={book} language={language} t={t} />
      </div>
    </>
  );
}

function Line({ book, language, t }: BookProps) {
  return (
    <div className="flex h-20 items-center gap-4 rounded-box border border-base-300 bg-base-200 px-3">
      <div className="w-10 shrink-0">
        <BookCover book={book} blank />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium" title={book.title}>
          {book.title}
        </p>
        <p className="truncate text-xs text-muted">{book.author ?? t.unknownAuthor}</p>
        <p className="truncate text-xs text-muted">{lastRead(book, language, t)}</p>
      </div>
      <div className="hidden w-44 shrink-0 sm:block">
        <BookTags book={book} language={language} />
      </div>
      <div className="w-36 shrink-0 lg:w-48">
        <BookProgress book={book} language={language} t={t} />
      </div>
    </div>
  );
}

function lastRead({ lastOpenedAt }: BookSummary, language: UiLanguage, t: Messages): string {
  if (lastOpenedAt === null) return t.neverOpened;
  return `${t.lastRead} ${new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(lastOpenedAt)}`;
}
