import { useEffect, useState } from "react";
import type { Backend, BookSummary } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey } from "../i18n";

/** The books of the library; `null` while they load. */
export function useBooks(backend: Backend) {
  const [books, setBooks] = useState<BookSummary[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  useEffect(() => {
    let active = true;
    backend
      .listBooks()
      .then((next) => {
        if (active) setBooks(next);
      })
      .catch((reason: unknown) => {
        if (active) setError(errorKey(reason));
      });
    return () => {
      active = false;
    };
  }, [backend]);

  return { books, error };
}
