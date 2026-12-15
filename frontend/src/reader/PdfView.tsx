import { useCallback, useEffect, useState } from "react";
import { openErrorKey } from "../errors";
import type { PdfPosition } from "./pdf/layout";
import { type PdfNavigation, PdfScroller } from "./pdf/PdfScroller";
import type { BookViewProps } from "./types";

/** The PDF inside the reader frame: reads the file in pieces and keeps the position (page + offset, T08). */
export function PdfView({ backend, book, t, settings, onSettings, onReady, onLocation, onError }: BookViewProps) {
  const read = useCallback((begin: number, end: number) => backend.readBookRange(book.id, begin, end), [backend, book.id]);
  const start = useStartPosition(backend, book.id);

  const ready = useCallback(
    (navigation: PdfNavigation) =>
      // TODO: the PDF outline as the table of contents; `href` would be the page number.
      onReady([], {
        goLeft: () => navigation.step(-1),
        goRight: () => navigation.step(1),
        goTo: (href) => navigation.goTo(Number.parseInt(href, 10) || 0),
      }),
    [onReady],
  );

  const moved = useCallback(
    (position: PdfPosition, pageCount: number) => {
      const progress = pageCount ? Math.min((position.page + position.offset / 1000) / pageCount, 1) : 0;
      onLocation({ progress, chapter: null, tocHref: null });
      backend
        .saveReadingPosition(book.id, { cfi: "", progress, segment: position.page, offset: position.offset })
        .catch(() => onError("errorPositionNotSaved"));
    },
    [backend, book.id, onLocation, onError],
  );

  const failed = useCallback((reason: unknown) => onError(openErrorKey(reason)), [onError]);

  if (start === undefined) return null;
  return (
    <PdfScroller
      read={read}
      initialPosition={start}
      onPosition={moved}
      onReady={ready}
      onError={failed}
      zoom={settings.pdfZoom}
      onZoom={(pdfZoom) => onSettings({ ...settings, pdfZoom })}
      t={t}
    />
  );
}

/** `undefined` while loading; `null` for a book never opened (or a saved position from another format). */
function useStartPosition(backend: BookViewProps["backend"], bookId: string) {
  const [start, setStart] = useState<PdfPosition | null | undefined>(undefined);
  useEffect(() => {
    let gone = false;
    backend.getReadingPosition(bookId).then(
      (saved) => {
        if (gone) return;
        setStart(saved?.segment === undefined ? null : { page: saved.segment, offset: saved.offset ?? 0 });
      },
      () => !gone && setStart(null),
    );
    return () => {
      gone = true;
    };
  }, [backend, bookId]);
  return start;
}
