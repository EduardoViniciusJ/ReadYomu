import { useLayoutEffect, useRef } from "react";
import type { BookSummary, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import { BookCover } from "./BookCover";
import { type BookActions, BookContextMenu, BookMenuButton } from "./BookMenu";
import { type BookProps, BookProgress, BookTags, lastRead } from "./BookMeta";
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

const SELECTED = "outline-2 outline-offset-6 outline-foreground";

interface BookShelfProps {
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
export function BookShelf({ books, query, view, selectedId, actions, language, t }: BookShelfProps) {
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
    const props = { book, selected: book.id === selectedId, actions, language, t };
    return (
      <div key={book.id} role="listitem" aria-setsize={books.length} aria-posinset={index + 1} className="min-w-0">
        <BookContextMenu book={book} actions={actions} t={t}>
          <div onDoubleClick={() => actions.onOpen(book)} className={`group/book @container relative rounded-md ${props.selected ? SELECTED : ""}`}>
            {grid ? <Card {...props} /> : <Line {...props} />}
          </div>
        </BookContextMenu>
      </div>
    );
  };

  // Focusable, so the arrow and page keys scroll it. The scroll bar always takes its
  // place: if it came and went, the covers would change size with it, and that could
  // bring it back, in an endless loop.
  return (
    <div
      ref={scroller}
      tabIndex={0}
      role="region"
      aria-label={t.books}
      className="min-h-0 flex-1 overflow-y-scroll p-6 -outline-offset-2"
    >
      <VirtualRows
        scroller={scroller}
        label={t.books}
        count={Math.ceil(books.length / columns)}
        rowHeight={grid ? cover * 1.5 + CAPTION_HEIGHT : LIST_ROW_HEIGHT}
      >
        {/* Centered: what the covers do not fill is the same on both sides, also when the
            books are fewer than the columns that fit. */}
        {(row) => (
          <div
            role="presentation"
            className={grid ? "grid justify-center-safe gap-6" : undefined}
            style={grid ? { gridTemplateColumns: `repeat(${Math.min(columns, books.length)}, ${cover}px)` } : undefined}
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

/** The title is the button, and its area covers the whole book. A double click opens it. */
function Title({ book, selected, actions, className }: ItemProps & { className: string }) {
  return (
    <button
      type="button"
      title={book.title}
      aria-pressed={selected}
      onClick={() => actions.onSelect(book)}
      className={`cursor-pointer text-left text-sm font-medium after:absolute after:inset-0 ${className}`}
    >
      {book.title}
    </button>
  );
}

function Card(props: ItemProps) {
  const { book, actions, language, t } = props;
  return (
    <>
      <BookCover book={book} />
      <BookMenuButton book={book} actions={actions} t={t} variant="outline" className="absolute top-2 right-2 z-10 opacity-0 transition-opacity group-hover/book:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100" />
      <Title {...props} className="mt-3 mb-0.5 line-clamp-2 leading-tight" />
      <p className="mb-1.5 truncate text-xs text-muted-foreground">{book.author ?? t.unknownAuthor}</p>
      <BookTags book={book} language={language} />
      <div className="mt-1.5">
        <BookProgress book={book} language={language} t={t} />
      </div>
    </>
  );
}

function Line(props: ItemProps) {
  const { book, actions, language, t } = props;
  return (
    <div className="slip flex h-20 items-center gap-4 px-4">
      <div className="w-9 shrink-0">
        <BookCover book={book} blank />
      </div>
      <div className="min-w-0 flex-1">
        <Title {...props} className="block w-full truncate" />
        <p className="truncate text-xs text-muted-foreground">{book.author ?? t.unknownAuthor}</p>
        <p className="truncate text-xs text-muted-foreground">{lastRead(book, language, t)}</p>
      </div>
      <div className="hidden w-44 shrink-0 @2xl:block">
        <BookTags book={book} language={language} />
      </div>
      <div className="hidden w-36 shrink-0 @md:block @3xl:w-48">
        <BookProgress book={book} language={language} t={t} />
      </div>
      <BookMenuButton book={book} actions={actions} t={t} className="relative z-10" />
    </div>
  );
}
