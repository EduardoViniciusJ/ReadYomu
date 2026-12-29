// What the user fills about the book is kept as it is typed: nothing is lost on closing.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Backend, BookCitation } from "../../contracts";
import type { MessageKey } from "../../i18n";
import { errorKey } from "../../errors";

export function useSavedFields(backend: Backend, bookId: string) {
  const [unsaved, setUnsaved] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  /** Only the newest is written, after the one being written: they cannot cross. */
  const next = useRef<BookCitation | null>(null);
  const writing = useRef(false);
  const write = useCallback(async () => {
    if (writing.current) return;
    writing.current = true;
    while (next.current) {
      const citation = next.current;
      next.current = null;
      try {
        await backend.saveCitation(bookId, citation);
        setError(null);
      } catch (reason) {
        setError(errorKey(reason));
        // Kept for the next change, or the next try on closing.
        next.current ??= citation;
        break;
      }
    }
    writing.current = false;
    setUnsaved(next.current !== null);
  }, [backend, bookId]);
  const save = useCallback(
    (citation: BookCitation) => {
      next.current = citation;
      setUnsaved(true);
      void write();
    },
    [write],
  );
  // A window closed by a link or with the book still writes what is left.
  useEffect(() => () => void write(), [write]);
  return { save, unsaved, saveError: error };
}
