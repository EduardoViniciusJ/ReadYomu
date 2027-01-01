import { useCallback, useEffect, useState } from "react";
import type { OcrStatus, ScannedPages } from "./contracts";

/** Hears the reading of every book. */
export function useOcrEvents(backend: Pick<ScannedPages, "subscribeOcr">, listener: (status: OcrStatus) => void) {
  useEffect(() => {
    let gone = false;
    const subscription = backend.subscribeOcr((status) => !gone && listener(status));
    // Without the events, the state is still asked for on opening.
    subscription.catch(() => {});
    return () => {
      gone = true;
      subscription.then((unsubscribe) => unsubscribe()).catch(() => {});
    };
  }, [backend, listener]);
}

/**
 * The reading of the scanned pages of one book; null until it is known. `answered` takes the
 * answer to a button, unless something was heard since `before`: that is newer.
 */
export function useOcr(backend: Pick<ScannedPages, "getOcrStatus" | "subscribeOcr">, bookId: string) {
  const [status, setStatus] = useState<OcrStatus | null>(null);
  const listener = useCallback((next: OcrStatus) => void (next.bookId === bookId && setStatus(next)), [bookId]);
  useOcrEvents(backend, listener);
  useEffect(() => {
    let gone = false;
    setStatus(null);
    backend.getOcrStatus(bookId).then(
      // An event that came first is newer.
      (asked) => !gone && setStatus((current) => (current?.bookId === bookId ? current : asked)),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [backend, bookId]);
  const answered = useCallback((next: OcrStatus, before: OcrStatus) => setStatus((current) => (current === before ? next : current)), []);
  return { status: status?.bookId === bookId ? status : null, answered };
}
