import { useCallback, useEffect, useRef, useState } from "react";
import type { Backend, BookLocator, Bookmark } from "../contracts";
import type { BookLocation, BookPlace } from "./types";

/** Longer texts are refused by Rust, which counts characters, not UTF-16 units. */
const MAX_TEXT = 200;

/** The bookmarks of the open book, in reading order. */
export function useBookmarks(backend: Backend, bookId: string, onError: (reason: unknown) => void) {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);

  // A second click before the answer would mark the same place twice.
  const adding = useRef(false);

  useEffect(() => {
    let gone = false;
    backend.listBookmarks(bookId).then(
      (listed) => !gone && setBookmarks(listed),
      (reason: unknown) => !gone && onError(reason),
    );
    return () => {
      gone = true;
    };
  }, [backend, bookId, onError]);

  const add = useCallback(
    async ({ quote, ...place }: BookPlace, chapter: string | null) => {
      if (adding.current) return;
      adding.current = true;
      try {
        const added = await backend.addBookmark(bookId, { ...place, quote: cut(quote), label: chapter && cut(chapter) });
        setBookmarks((current) => [...current, added].sort(compare));
      } catch (reason) {
        onError(reason);
      } finally {
        adding.current = false;
      }
    },
    [backend, bookId, onError],
  );

  const remove = useCallback(
    async (id: string) => {
      try {
        await backend.deleteBookmark(bookId, id);
        setBookmarks((current) => current.filter((bookmark) => bookmark.id !== id));
      } catch (reason) {
        onError(reason);
      }
    },
    [backend, bookId, onError],
  );
  return { bookmarks, add, remove };
}

/** The bookmarks on screen. The end of the screen already belongs to the next page. */
export function bookmarksOn(bookmarks: Bookmark[], { start, end, has }: BookLocation["visible"]): Bookmark[] {
  if (has) return bookmarks.filter(has);
  return bookmarks.filter((bookmark) => {
    const fromStart = compare(bookmark, start);
    return fromStart === 0 || (fromStart > 0 && compare(bookmark, end) < 0);
  });
}

const compare = (a: BookLocator, b: BookLocator) => a.segment - b.segment || a.offset - b.offset;

function cut(text: string): string {
  return Array.from(text.replace(/\s+/g, " ").trim()).slice(0, MAX_TEXT).join("");
}
