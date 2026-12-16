import { useCallback, useEffect, useState } from "react";
import type { Backend, BookSummary } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey } from "../i18n";

/** A long import finishes many files in a row: one reading of the list serves several. */
const RELOAD_DELAY_MS = 200;

/** The books of the library; `null` while they load. Reads them again when `version` changes. */
export function useBooks(backend: Backend, version: number) {
  const [books, setBooks] = useState<BookSummary[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [reloads, setReloads] = useState(0);
  const [shown, setShown] = useState(version);

  useEffect(() => {
    if (version === shown) return;
    const timer = setTimeout(() => setShown(version), RELOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [version, shown]);

  useEffect(() => {
    let active = true;
    backend
      .listBooks()
      .then((next) => {
        if (!active) return;
        setBooks(next);
        setError(null);
      })
      .catch((reason: unknown) => {
        if (active) setError(errorKey(reason));
      });
    return () => {
      active = false;
    };
  }, [backend, shown, reloads]);

  const reload = useCallback(() => setReloads((count) => count + 1), []);
  return { books, error, reload };
}
