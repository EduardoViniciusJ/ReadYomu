import { type RefObject, useEffect, useId, useRef } from "react";
import type { BookSummary, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { BookCover } from "./BookCover";
import { type BookActions, BookContextMenu, BookMenuButton } from "./BookMenu";
import { type BookProps, BookProgress, BookTags, FormatTag, lastRead, ReadSoFar } from "./BookMeta";
import type { Query } from "./query";
import { useWidth } from "./useWidth";
import { topIn, VirtualRows } from "./VirtualRows";

export type CoverSize = "small" | "medium" | "large";
export interface View {
  layout: "grid" | "list";
  coverSize: CoverSize;
}

// In pixels; they match the classes below.
const MIN_COVER_WIDTH: Record<CoverSize, number> = { small: 108, medium: 138, large: 190 };
/** The title, how far the reading is and the space until the next row. */
const CAPTION_HEIGHT = 74;
const GAP = 20;
const LIST_ROW_HEIGHT = 84;
/** The title and the choices above the books. */
const HEADING = 72;

interface BookShelfProps {
  /** What scrolls, with the books and whatever is above them. */
  scroller: RefObject<HTMLElement | null>;
  books: BookSummary[];
  query: Query;
  view: View;
  /** The book whose details are open. */
  selectedId: string | null;
  actions: BookActions;
  language: UiLanguage;
  t: Messages;
}

interface ItemProps extends BookProps {
  selected: boolean;
  actions: BookActions;
}

/** The books, as a grid of covers or as a list. */
export function BookShelf({ scroller, books, query, view, selectedId, actions, language, t }: BookShelfProps) {
  const shelf = useRef<HTMLDivElement>(null);
  const width = useWidth(shelf);
  const grid = view.layout === "grid";
  const { columns, cover } = grid ? gridOf(width, MIN_COVER_WIDTH[view.coverSize]) : { columns: 1, cover: 0 };

  // A new search or layout starts from the first book, without jumping if it is on the screen.
  useEffect(() => {
    const box = scroller.current;
    if (box && shelf.current) box.scrollTop = Math.min(box.scrollTop, Math.max(0, topIn(box, shelf.current) - HEADING));
  }, [scroller, query, view]);

  const item = (index: number) => {
    const book = books[index];
    if (!book) return null;
    const props = { book, selected: book.id === selectedId, actions, language, t };
    return (
      <div key={book.id} role="listitem" aria-setsize={books.length} aria-posinset={index + 1} className="min-w-0">
        <BookContextMenu book={book} actions={actions} t={t}>
          <div data-book={book.id} data-chosen={props.selected || undefined} className="group/book @container relative">
            {grid ? <Card {...props} /> : <Line {...props} />}
          </div>
        </BookContextMenu>
      </div>
    );
  };

  return (
    <div ref={shelf} role="region" aria-label={t.books} className="mb-6">
      <VirtualRows
        scroller={scroller}
        label={t.books}
        count={Math.ceil(books.length / columns)}
        rowHeight={grid ? cover * 1.5 + CAPTION_HEIGHT : LIST_ROW_HEIGHT}
      >
        {(row) => (
          <div
            role="presentation"
            className={grid ? "grid gap-5" : undefined}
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
  const fill = (width - GAP * (columns - 1)) / columns;
  return { columns, cover: Math.max(minCover, Math.min(fill, minCover * 1.4)) };
}

/** The title is the button, and its area covers the whole book: one click opens it. */
function Title({ book, actions, className, formatId }: ItemProps & { className: string; formatId: string }) {
  return (
    <button
      type="button"
      title={book.title}
      aria-describedby={formatId}
      onClick={() => actions.onOpen(book)}
      className={`block w-full cursor-pointer truncate text-left text-sm font-semibold after:absolute after:inset-0 ${className}`}
    >
      {book.title}
    </button>
  );
}

function Card(props: ItemProps) {
  const { book, actions, language, t } = props;
  const formatId = useId();
  return (
    <>
      <div className="book-cover relative">
        <BookCover book={book} />
        <FormatTag book={book} id={formatId} />
      </div>
      <BookMenuButton book={book} actions={actions} t={t} variant="outline" className="absolute top-2 right-2 z-10 opacity-0 transition-opacity group-hover/book:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100" />
      <Title {...props} formatId={formatId} className="mt-2.5" />
      <ReadSoFar book={book} language={language} t={t} />
    </>
  );
}

function Line(props: ItemProps) {
  const { book, actions, language, t } = props;
  const formatId = useId();
  return (
    <div className="flex h-21 items-center gap-4 border-b border-border px-1 transition-colors group-hover/book:bg-accent/50">
      <div className="w-9 shrink-0">
        <BookCover book={book} blank />
      </div>
      <div className="min-w-0 flex-1">
        <Title {...props} formatId={formatId} className="" />
        <p className="truncate text-xs text-muted-foreground">{book.author ?? t.unknownAuthor}</p>
        <p className="truncate text-xs text-muted-foreground">{lastRead(book, language, t)}</p>
      </div>
      <div className="shrink-0 @2xl:w-44">
        <BookTags book={book} language={language} formatId={formatId} languageClass="hidden @2xl:inline-flex" />
      </div>
      <div className="hidden w-36 shrink-0 @md:block @3xl:w-48">
        <BookProgress book={book} language={language} t={t} />
      </div>
      <BookMenuButton book={book} actions={actions} t={t} className="relative z-10" />
    </div>
  );
}
