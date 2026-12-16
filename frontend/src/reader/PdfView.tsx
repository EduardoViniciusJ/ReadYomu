import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BookLocator, ReadingStep } from "../contracts";
import { openErrorKey } from "../errors";
import type { PdfPosition, PdfStep } from "./pdf/layout";
import { type PdfNavigation, PdfScroller } from "./pdf/PdfScroller";
import { pageNumber } from "./pages";
import { inOrder } from "./position";
import type { BookLocation, BookPage, BookViewProps } from "./types";

/** The PDF inside the reader frame: reads the file in pieces and keeps the position (page + offset, T08). */
export function PdfView(props: BookViewProps) {
  const { backend, book, t, settings, onSettings, onReady, onLocation, onError, onExternalLink } = props;
  const read = useCallback((begin: number, end: number) => backend.readBookRange(book.id, begin, end), [backend, book.id]);
  const start = useStartPosition(backend, book.id);

  const pageCount = useRef(0);
  const shown = useRef<BookLocation | null>(null);
  const lastSave = useRef<Promise<unknown>>(Promise.resolve());

  const ready = useCallback(
    (navigation: PdfNavigation) =>
      // TODO: the PDF outline as the table of contents; `href` would be the page number.
      onReady([], {
        goLeft: () => navigation.step(-1),
        goRight: () => navigation.step(1),
        goTo: (href) => navigation.goTo({ page: Number.parseInt(href, 10) || 0, offset: 0 }),
        goToPage: (typed) => {
          const page = pageNumber(typed, pageCount.current);
          if (page !== null) navigation.goTo({ page: page - 1, offset: 0 });
          return page !== null;
        },
        goToPlace: ({ segment, offset }) => navigation.goTo({ page: segment, offset }),
        place: () => ({ cfi: "", ...locatorOf(navigation.position()), quote: "" }),
        savePosition: () => {
          navigation.flush();
          return lastSave.current;
        },
        show: ({ locator, snippet }, occurrence) => navigation.show(locator.segment, { match: snippet.match, occurrence }),
        clearMark: () => navigation.clearMark(),
        clearSelection: navigation.clearSelection,
        focus: navigation.focus,
        nextHighlight: navigation.nextHighlight,
      }),
    [onReady],
  );

  const save = useMemo(() => inOrder((step: ReadingStep) => backend.saveReadingPosition(book.id, step)), [backend, book.id]);
  const moved = useCallback(
    ({ start, end, arrivedBy }: PdfStep, pageCount: number) => {
      const progress = pageCount ? Math.min((start.page + start.offset / 1000) / pageCount, 1) : 0;
      const visible = { start: locatorOf(start), end: locatorOf(end) };
      shown.current = { progress, chapter: null, tocHref: null, page: pageOf(start.page, pageCount), visible };
      onLocation(shown.current);
      lastSave.current = save({ cfi: "", progress, ...locatorOf(start), visibleEnd: locatorOf(end), arrivedBy });
      lastSave.current.catch(() => onError("errorPositionNotSaved"));
    },
    [save, onLocation, onError],
  );

  // The position waits for the scrolling to stop; the number of the page does not.
  const turned = useCallback(
    (page: number, count: number) => {
      pageCount.current = count;
      if (!shown.current) return;
      shown.current = { ...shown.current, progress: page / count, page: pageOf(page, count) };
      onLocation(shown.current);
    },
    [onLocation],
  );

  const failed = useCallback((reason: unknown) => onError(openErrorKey(reason)), [onError]);

  if (start === undefined) return null;
  return (
    <PdfScroller
      read={read}
      initialPosition={start}
      onPosition={moved}
      onPage={turned}
      onReady={ready}
      onError={failed}
      onExternalLink={onExternalLink}
      zoom={settings.pdfZoom}
      onZoom={(pdfZoom) => onSettings({ ...settings, pdfZoom })}
      highlights={props.highlights}
      notes={props.notes}
      onSelection={props.onSelection}
      onAnnotation={props.onAnnotation}
      onHighlightMoved={props.onHighlightMoved}
      t={t}
    />
  );
}

const pageOf = (page: number, count: number): BookPage => ({ current: String(page + 1), last: String(count), approximate: false });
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
