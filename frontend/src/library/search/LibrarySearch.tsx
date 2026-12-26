import { SearchIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef } from "react";
import { Button } from "../../components/ui/button";
import { InputGroup } from "../../components/ui/input";
import type { BookHits, BookSummary, SearchHit } from "../../contracts";
import type { MessageKey, Messages } from "../../i18n";
import { LIBRARY_KEYS, pressed } from "../../keys";
import type { StartAt } from "../../reader/types";
import { occurrenceOf } from "../../reader/useSearch";
import { BookCover } from "../BookCover";
import type { LibrarySearch as Search } from "./useLibrarySearch";

/** Rust refuses longer ones. */
const MAX_QUERY = 200;

interface LibrarySearchProps {
  search: Search;
  onOpen: (book: BookSummary, at: StartAt) => void;
  /** Error from outside this screen. */
  error: MessageKey | null;
  t: Messages;
  /** Opens the sidebar in a narrow window. */
  menu?: ReactNode;
}

/** Search in the text of every book: the results by book; a click opens it at the place. */
export function LibrarySearch({ search, onOpen, error, t, menu }: LibrarySearchProps) {
  const { found, loading } = search;
  const problem = error ?? search.error;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isSearchShortcut(event)) input.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    search.search();
  };

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-5 overflow-y-auto px-6 pt-6 pb-8">
      <div className="flex items-center gap-3">
        {menu}
        <h1 className="text-2xl font-semibold tracking-tight">{t.searchBooks}</h1>
      </div>
      <form role="search" onSubmit={submit} className="flex max-w-2xl gap-2">
        <InputGroup className="w-full">
          <SearchIcon />
          <input
            ref={input}
            type="search"
            // The user just asked to search.
            autoFocus
            maxLength={MAX_QUERY}
            aria-label={t.wordOrPhrase}
            placeholder={t.wordOrPhrase}
            value={search.query}
            onChange={(event) => search.setQuery(event.target.value)}
          />
        </InputGroup>
        <Button variant="default" size="default" type="submit" disabled={!search.query.trim()}>
          {t.searchAction}
        </Button>
      </form>
      {problem && (
        <p role="alert" className="text-destructive">
          {t[problem]}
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
    </main>
  );
}

function statusOf({ found, loading, error }: Search, t: Messages): string | null {
  if (loading) return t.searchingBooks;
  if (error) return null;
  if (!found) return t.searchBooksHint;
  return found.books.length === 0 ? t.noBooksWithIt : null;
}

export function isSearchShortcut(event: KeyboardEvent): boolean {
  return !event.altKey && pressed(LIBRARY_KEYS.searchBooks, event);
}

interface BookResultProps {
  item: BookHits;
  onOpen: LibrarySearchProps["onOpen"];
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
        <h2 className="font-medium break-words">{book.title}</h2>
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
