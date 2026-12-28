import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BookLocator, ReadingStep } from "../contracts";
import { openErrorKey } from "../errors";
import type { PdfOutlineItem } from "./pdf/engine";
import type { PdfPosition, PdfStep } from "./pdf/layout";
import { type PdfNavigation, PdfScroller } from "./pdf/PdfScroller";
import { pdfProgress } from "./highlightNav/progress";
import { pageNumber } from "./pages";
import { inOrder } from "./position";
import { pdfSpeech } from "./speech/pdfSpeech";
import type { BookLocation, BookPage, BookViewProps, TocItem } from "./types";

/** Thousandths of the page left above a highlight jumped to. */
const ABOVE_HIGHLIGHT = 30;

/** The PDF inside the reader frame: reads the file in pieces and keeps the position (page + offset, T08). */
export function PdfView(props: BookViewProps) {
  const { backend, book, t, settings, onSettings, onReady, onToc, onLocation, onError, onExternalLink } = props;
  const read = useCallback((begin: number, end: number) => backend.readBookRange(book.id, begin, end), [backend, book.id]);
  const start = useStartPosition(backend, book.id);

  const pageCount = useRef(0);
  const shown = useRef<BookLocation | null>(null);
  const lastSave = useRef<Promise<unknown>>(Promise.resolve());
  const chapters = useRef<Chapter[]>([]);

  const ready = useCallback(
    (navigation: PdfNavigation) => {
      onReady([], {
        goLeft: () => navigation.step(-1),
        goRight: () => navigation.step(1),
        zoom: navigation.zoom,
        goTo: (href) => {
          const place = placeOf(href);
          if (place) navigation.goTo(place);
        },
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
        // A little above it: right at the top, a rounded pixel would count as off the screen.
        showHighlight: ({ id, segment, offset }) => navigation.showHighlight(id, { page: segment, offset: Math.max(offset - ABOVE_HIGHLIGHT, 0) }),
        progressOf: async (places) => places.map((place) => pdfProgress(place, pageCount.current)),
        locate: navigation.locate,
        speech: pdfSpeech(navigation.pages, book.language),
      });
      void navigation.outline().then((outline) => {
        const toc = tocOf(outline, navigation.pages.count());
        chapters.current = chaptersOf(toc);
        onToc(toc);
        if (shown.current) onLocation(withChapter(shown.current, chapters.current));
      });
    },
    [onReady, onToc, onLocation, book.language],
  );

  const save = useMemo(() => inOrder((step: ReadingStep) => backend.saveReadingPosition(book.id, step)), [backend, book.id]);
  const moved = useCallback(
    ({ start, end, arrivedBy }: PdfStep, pageCount: number) => {
      const progress = pageCount ? progressAt(start, pageCount) : 0;
      const visible = { start: locatorOf(start), end: locatorOf(end) };
      const located = { progress, chapter: null, tocHref: null, page: pageOf(start.page, pageCount), visible };
      shown.current = withChapter(located, chapters.current);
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
      const turnedTo = { ...shown.current, progress: page / count, page: pageOf(page, count) };
      shown.current = withChapter(turnedTo, chapters.current, { page, offset: 0 });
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
      settings={settings}
      onSettings={(next) => onSettings({ ...settings, ...next })}
      highlights={props.highlights}
      notes={props.notes}
      onSelection={props.onSelection}
      onAnnotation={props.onAnnotation}
      onHighlightMoved={props.onHighlightMoved}
      onMoved={props.onMoved}
      onLeaving={props.onLeaving}
      t={t}
    />
  );
}

/** An entry of the outline that points somewhere, in the order of the outline. */
interface Chapter {
  label: string;
  href: string;
  place: PdfPosition;
}

/** `href` is "page:offset"; the page is the real one. */
function tocOf(items: PdfOutlineItem[], pageCount: number): TocItem[] {
  return items.map(({ label, place, items: subitems }) => ({
    label,
    href: place ? `${place.page}:${place.offset}` : "",
    page: place ? String(place.page + 1) : null,
    subitems: subitems.length > 0 ? tocOf(subitems, pageCount) : undefined,
    ...(place && pageCount > 0 && { start: progressAt(place, pageCount) }),
  }));
}

/** How far into the book a place is, from 0 to 1. */
function progressAt({ page, offset }: PdfPosition, pageCount: number): number {
  return Math.min((page + offset / 1000) / pageCount, 1);
}

function placeOf(href: string): PdfPosition | null {
  const [page, offset] = href.split(":").map(Number);
  return Number.isInteger(page) && Number.isInteger(offset) ? { page: page as number, offset: offset as number } : null;
}

function chaptersOf(toc: TocItem[]): Chapter[] {
  return toc.flatMap(({ label, href, subitems }) => {
    const place = placeOf(href);
    return [...(place ? [{ label: label.trim(), href, place }] : []), ...chaptersOf(subitems ?? [])];
  });
}

/** The last entry that starts at or before the top of the screen. */
function withChapter(location: BookLocation, chapters: Chapter[], top?: PdfPosition): BookLocation {
  const { page: segment, offset } = top ?? { page: location.visible.start.segment, offset: location.visible.start.offset };
  let current: Chapter | null = null;
  for (const chapter of chapters) {
    const { page, offset: at } = chapter.place;
    const before = page < segment || (page === segment && at <= offset);
    const later = !current || page > current.place.page || (page === current.place.page && at >= current.place.offset);
    if (before && later) current = chapter;
  }
  return { ...location, chapter: current?.label || null, tocHref: current?.href ?? null, chapterEnd: endOf(chapters, { page: segment, offset }, Number(location.page?.last)) };
}

/** Where the first chapter after a place starts, or the end of the book. */
function endOf(chapters: Chapter[], { page, offset }: PdfPosition, pageCount: number): number | null {
  if (chapters.length === 0 || !pageCount) return null;
  const starts = chapters.filter(({ place }) => place.page > page || (place.page === page && place.offset > offset)).map(({ place }) => (place.page + place.offset / 1000) / pageCount);
  return Math.min(1, ...starts);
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
