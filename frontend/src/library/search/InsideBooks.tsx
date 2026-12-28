import { TextSearchIcon } from "lucide-react";
import { type RefObject, useEffect, useRef } from "react";
import { Button } from "../../components/ui/button";
import type { BookHits, BookSummary, SearchHit } from "../../contracts";
import type { Messages } from "../../i18n";
import type { StartAt } from "../../reader/types";
import { occurrenceOf } from "../../reader/useSearch";
import { BookCover } from "../BookCover";
import { topIn } from "../VirtualRows";
import type { LibrarySearch as Search } from "./useLibrarySearch";

/** The way from the titles to the text of the books, for who does not press Enter. */
export function SearchInside({ search, t }: { search: Search; t: Messages }) {
  return (
    <Button variant="ghost" size="default" className="mb-5 -ml-2.5 w-fit max-w-full px-2.5 font-normal" onClick={search.search}>
      <TextSearchIcon />
      <span className="truncate">{t.searchInside.replace("{text}", search.query.trim())}</span>
    </Button>
  );
}

interface InsideBooksProps {
  search: Search;
  /** What scrolls, with the titles above. */
  scroller: RefObject<HTMLElement | null>;
  onOpen: (book: BookSummary, at: StartAt) => void;
  t: Messages;
}

/** What was found in the text of every book, by book; a click opens it at the place. */
export function InsideBooks({ search, scroller, onOpen, t }: InsideBooksProps) {
  const { found, loading, error } = search;
  const results = useRef<HTMLElement>(null);
  // Below many titles, nobody would see that something was found.
  useEffect(() => {
    const box = scroller.current;
    if (!box || !results.current) return;
    const top = topIn(box, results.current);
    if (top - box.scrollTop > box.clientHeight / 2) box.scrollTop = top - 16;
  }, [scroller]);
  return (
    <section ref={results} aria-label={t.insideBooks} className="mb-8 flex flex-col gap-4">
      <h2 className="text-lg font-semibold tracking-tight">{t.insideBooks}</h2>
      {error && (
        <p role="alert" className="text-destructive">
          {t[error]}
        </p>
      )}
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {statusOf(search, t)}
      </p>
      {found && found.books.length > 0 && (
        <ol aria-label={t.searchResults} className="flex max-w-3xl flex-col gap-6">
          {found.books.map((item) => (
            <BookResult key={item.book.id} item={item} onOpen={onOpen} onMore={() => void search.moreIn(item)} t={t} />
          ))}
        </ol>
      )}
      {found?.nextCursor && !loading && (
        <Button className="self-start" onClick={search.more}>
          {t.moreBooks}
        </Button>
      )}
    </section>
  );
}

function statusOf({ found, loading, error }: Search, t: Messages): string | null {
  if (loading) return t.searchingBooks;
  if (error) return null;
  return found?.books.length === 0 ? t.noBooksWithIt : null;
}

interface BookResultProps {
  item: BookHits;
  onOpen: InsideBooksProps["onOpen"];
  onMore: () => void;
  t: Messages;
}

function BookResult({ item: { book, hits, nextCursor }, onOpen, onMore, t }: BookResultProps) {
  return (
    <li className="flex gap-4">
      <div className="w-12 shrink-0">
        <BookCover book={book} blank />
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="font-medium break-words">{book.title}</h3>
        <p className="text-sm text-muted-foreground">{book.author ?? t.unknownAuthor}</p>
        <ul aria-label={book.title} className="mt-1 -ml-2 flex flex-col gap-0.5">
          {hits.map((hit, index) => (
            <li key={index}>
              <Hit book={book} hit={hit} onClick={() => onOpen(book, { hit, occurrence: occurrenceOf(hits, index) })} t={t} />
            </li>
          ))}
        </ul>
        {nextCursor && (
          <Button variant="ghost" size="xs" className="-ml-2 mt-1" onClick={onMore}>
            {t.moreInBook}
          </Button>
        )}
      </div>
    </li>
  );
}

function Hit({ book, hit, onClick, t }: { book: BookSummary; hit: SearchHit; onClick: () => void; t: Messages }) {
  return (
    <button type="button" className="w-full cursor-pointer rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/60" onClick={onClick}>
      {book.format === "pdf" && (
        <span className="block text-xs text-muted-foreground">
          {t.page} {hit.locator.segment + 1}
        </span>
      )}
      {hit.snippet.before}
      <mark className="rounded-xs bg-found text-found-foreground">{hit.snippet.match}</mark>
      {hit.snippet.after}
    </button>
  );
}
