import { useCallback, useEffect, useMemo, useState } from "react";
import type { PdfPageView, PdfViewStore } from "../../contracts";
import { errorKey } from "../../errors";
import type { MessageKey } from "../../i18n";
import { inOrder } from "../position";
import { PLAIN_VIEW } from "./pieces";

/** Every place that shows a book: in the split screen, both sides change together. */
const watching = new Set<(bookId: string, view: PdfPageView) => void>();

/** How the pages of the book are shown; null while loading. Without an answer, as they are in the file. */
export function usePageView(backend: PdfViewStore, bookId: string, onError: (key: MessageKey) => void) {
  const [view, setView] = useState<PdfPageView | null>(null);
  useEffect(() => {
    let gone = false;
    backend.getPdfView(bookId).then(
      (saved) => !gone && setView(saved),
      () => !gone && setView(PLAIN_VIEW),
    );
    const changed = (id: string, next: PdfPageView) => {
      if (id !== bookId) return;
      // What was still being read is older.
      gone = true;
      setView(next);
    };
    watching.add(changed);
    return () => {
      gone = true;
      watching.delete(changed);
    };
  }, [backend, bookId]);
  const save = useMemo(() => inOrder((next: PdfPageView) => backend.setPdfView(bookId, next)), [backend, bookId]);
  const change = useCallback(
    (next: PdfPageView) => {
      watching.forEach((changed) => changed(bookId, next));
      save(next).catch((reason: unknown) => onError(errorKey(reason)));
    },
    [save, bookId, onError],
  );
  return [view, change] as const;
}
