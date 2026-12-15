import { useCallback, useEffect, useRef, useState } from "react";
import type { Backend, SearchHit } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey } from "../i18n";

interface Found {
  query: string;
  hits: SearchHit[];
  /** Null when there is nothing more to load. */
  nextCursor: string | null;
}

/** Search in one book, a page of results at a time. An answer to an old query is dropped. */
export function useSearch(backend: Backend, bookId: string) {
  const [found, setFound] = useState<Found | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const turn = useRef(0);
  useEffect(() => () => void turn.current++, []);

  const load = useCallback(
    async (query: string, before: SearchHit[], cursor: string | null) => {
      const mine = ++turn.current;
      setLoading(true);
      setError(null);
      try {
        const page = await backend.searchBook(bookId, query, cursor);
        if (mine !== turn.current) return null;
        const hits = [...before, ...page.hits];
        setFound({ query, hits, nextCursor: page.nextCursor });
        return hits;
      } catch (reason) {
        if (mine === turn.current) setError(errorKey(reason));
        return null;
      } finally {
        if (mine === turn.current) setLoading(false);
      }
    },
    [backend, bookId],
  );

  const search = (query: string) => {
    setFound(null);
    return load(query, [], null);
  };
  const more = async () => (found?.nextCursor ? load(found.query, found.hits, found.nextCursor) : null);
  return { found, loading, error, search, more };
}

/** How many results before `index` have the same text in the same segment. */
export function occurrenceOf(hits: SearchHit[], index: number): number {
  const hit = hits[index];
  if (!hit) return 0;
  const same = (other: SearchHit) => other.locator.segment === hit.locator.segment && other.snippet.match === hit.snippet.match;
  return hits.slice(0, index).filter(same).length;
}
