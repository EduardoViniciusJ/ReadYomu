import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BookLocator, ReadingStep } from "../contracts";
import { openErrorKey } from "../errors";
import type { PdfPosition, PdfStep } from "./pdf/layout";
import { type PdfNavigation, PdfScroller } from "./pdf/PdfScroller";
import { inOrder } from "./position";
import type { BookViewProps } from "./types";

/** The PDF inside the reader frame: reads the file in pieces and keeps the position (page + offset, T08). */
export function PdfView({ backend, book, t, settings, onSettings, onReady, onLocation, onError, onExternalLink }: BookViewProps) {
  const read = useCallback((begin: number, end: number) => backend.readBookRange(book.id, begin, end), [backend, book.id]);
  const start = useStartPosition(backend, book.id);

  const lastSave = useRef<Promise<unknown>>(Promise.resolve());

  const ready = useCallback(
    (navigation: PdfNavigation) =>
      // TODO: the PDF outline as the table of contents; `href` would be the page number.
      onReady([], {
        goLeft: () => navigation.step(-1),
        goRight: () => navigation.step(1),
        goTo: (href) => navigation.goTo({ page: Number.parseInt(href, 10) || 0, offset: 0 }),
        goToProgress: (progress) => navigation.goToProgress(progress),
        goToPlace: ({ segment, offset }) => navigation.goTo({ page: segment, offset }),
        place: () => ({ cfi: "", ...locatorOf(navigation.position()), quote: "" }),
        savePosition: () => {
          navigation.flush();
          return lastSave.current;
        },
        show: ({ locator, snippet }, occurrence) => navigation.show(locator.segment, { match: snippet.match, occurrence }),
        clearMark: () => navigation.clearMark(),
      }),
    [onReady],
  );

  const save = useMemo(() => inOrder((step: ReadingStep) => backend.saveReadingPosition(book.id, step)), [backend, book.id]);
  const moved = useCallback(
    ({ start, end, arrivedBy }: PdfStep, pageCount: number) => {
      const progress = pageCount ? Math.min((start.page + start.offset / 1000) / pageCount, 1) : 0;
      onLocation({ progress, chapter: null, tocHref: null, visible: { start: locatorOf(start), end: locatorOf(end) } });
      lastSave.current = save({ cfi: "", progress, ...locatorOf(start), visibleEnd: locatorOf(end), arrivedBy });
      lastSave.current.catch(() => onError("errorPositionNotSaved"));
    },
    [save, onLocation, onError],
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
      onExternalLink={onExternalLink}
      zoom={settings.pdfZoom}
      onZoom={(pdfZoom) => onSettings({ ...settings, pdfZoom })}
      t={t}
    />
  );
}

const locatorOf = ({ page, offset }: PdfPosition): BookLocator => ({ segment: page, offset });

/** `undefined` while loading; `null` for a book never opened. */
function useStartPosition(backend: BookViewProps["backend"], bookId: string) {
  const [start, setStart] = useState<PdfPosition | null | undefined>(undefined);
  useEffect(() => {
    let gone = false;
    backend.getReadingPosition(bookId).then(
      (saved) => {
        if (gone) return;
        setStart(saved && { page: saved.segment, offset: saved.offset });
      },
      () => !gone && setStart(null),
    );
    return () => {
      gone = true;
    };
  }, [backend, bookId]);
  return start;
}
