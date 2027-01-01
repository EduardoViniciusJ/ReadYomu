import { useCallback, useEffect, useState } from "react";
import type { BookSummary, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import type { OcrStatus } from "./contracts";
import { OcrNotice, type OcrStore } from "./OcrNotice";
import { useOcrEvents } from "./useOcr";

interface OcrPanelProps {
  backend: OcrStore;
  books: BookSummary[];
  /** Its details are open, and say it there. */
  selectedId: string | null;
  language: UiLanguage;
  t: Messages;
}

/** The books whose scanned pages are being read now, or that could not be, over the shelf. */
export function OcrPanel({ backend, books, selectedId, language, t }: OcrPanelProps) {
  const [statuses, setStatuses] = useState<OcrStatus[]>([]);
  const heard = useCallback((next: OcrStatus) => setStatuses((current) => withStatus(current, next)), []);
  useOcrEvents(backend, heard);
  useEffect(() => {
    let gone = false;
    const isNew = (current: OcrStatus[], { bookId }: OcrStatus) => !current.some((status) => status.bookId === bookId);
    backend.listOcr().then(
      // What came as an event is newer.
      (asked) => !gone && setStatuses((current) => [...current, ...asked.filter((status) => isNew(current, status))]),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [backend]);
  const answered = useCallback((next: OcrStatus, before: OcrStatus) => setStatuses((current) => (current.includes(before) ? withStatus(current, next) : current)), []);
  const shown = statuses.flatMap((status) => {
    const book = books.find(({ id }) => id === status.bookId);
    return book && book.id !== selectedId && !(status.state === "finished" && status.failed === 0) ? [{ status, title: book.title }] : [];
  });
  if (shown.length === 0) return null;
  return (
    <section aria-label={t.scannedPages} className="tile mb-6 flex empty:hidden max-h-48 shrink-0 animate-born flex-col gap-3 overflow-y-auto">
      {shown.map(({ status, title }) => (
        <OcrNotice key={status.bookId} backend={backend} status={status} onStatus={answered} title={title} language={language} t={t} />
      ))}
    </section>
  );
}

function withStatus(statuses: OcrStatus[], next: OcrStatus): OcrStatus[] {
  const isKnown = statuses.some(({ bookId }) => bookId === next.bookId);
  return isKnown ? statuses.map((status) => (status.bookId === next.bookId ? next : status)) : [...statuses, next];
}
