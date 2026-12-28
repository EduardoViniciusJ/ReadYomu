import { useCallback, useEffect, useRef, useState } from "react";
import type { Backend, BookHits } from "../../contracts";
import { errorKey } from "../../errors";
import type { MessageKey } from "../../i18n";

/** Books shown before the user asks for more. */
const BOOKS_AT_ONCE = 20;

interface Found {
  query: string;
  books: BookHits[];
  /** Null when every book was searched. */
  nextCursor: string | null;
}

export type LibrarySearch = ReturnType<typeof useLibrarySearch>;

/**
 * The search of the library. The text filters the titles at each letter; looking inside
 * the books costs more, so it waits to be asked. It lives above the library, so the text
 * and the results are still there when the reader closes. The answers to an old query are
 * dropped.
 */
export function useLibrarySearch(backend: Backend) {
  const [query, setQuery] = useState("");
  /** What was looked for inside the books. */
  const [asked, setAsked] = useState<string | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const turn = useRef(0);
  useEffect(() => () => void turn.current++, []);

  /** Each answer covers part of the library: it asks again until there are enough books. */
  const load = useCallback(
    async (query: string, cursor: string | null) => {
      const mine = ++turn.current;
      setLoading(true);
      setError(null);
      try {
        let next = cursor;
        let count = 0;
        do {
          const page = await backend.searchLibrary(query, next);
          if (mine !== turn.current) return;
          next = page.nextCursor;
          count += page.books.length;
          setFound((before) => ({ query, books: [...(before?.books ?? []), ...page.books], nextCursor: page.nextCursor }));
        } while (next !== null && count < BOOKS_AT_ONCE);
      } catch (reason) {
        if (mine === turn.current) setError(errorKey(reason));
      } finally {
        if (mine === turn.current) setLoading(false);
      }
    },
    [backend],
  );

  const search = () => {
    if (!query.trim()) return;
    setAsked(query);
    setFound(null);
    void load(query, null);
  };
  const more = () => {
    if (found?.nextCursor) void load(found.query, found.nextCursor);
  };
  /** The next hits of one book, after the ones on screen. */
  const moreIn = async ({ book, nextCursor }: BookHits) => {
    if (!found || nextCursor === null) return;
    const { query } = found;
    setError(null);
    try {
      const page = await backend.searchBook(book.id, query, nextCursor);
      const grow = (item: BookHits) =>
        // Not the same cursor: another click already brought these.
        item.book.id === book.id && item.nextCursor === nextCursor
          ? { ...item, hits: [...item.hits, ...page.hits], nextCursor: page.nextCursor }
          : item;
      setFound((now) => (now?.query === query ? { ...now, books: now.books.map(grow) } : now));
    } catch (reason) {
      setError(errorKey(reason));
    }
  };
  const forget = (bookId: string) =>
    setFound((now) => now && { ...now, books: now.books.filter(({ book }) => book.id !== bookId) });

  /** With another text in the field, the results no longer answer it. */
  const inBooks = asked !== null && asked === query;

  return { query, setQuery, inBooks, found, loading, error, search, more, moreIn, forget };
}
