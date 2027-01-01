import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BookLocator, ReadingStep } from "../contracts";
import { openErrorKey } from "../errors";
import { useOcr } from "../ocr/useOcr";
import type { PdfOutlineItem } from "./pdf/engine";
import type { PdfPosition, PdfStep } from "./pdf/layout";
import { type PdfNavigation, PdfScroller } from "./pdf/PdfScroller";
import { pdfProgress } from "./highlightNav/progress";
import { placeOf as placeOfHighlight } from "./annotations/NotesPanel";
import { pageNumber } from "./pages";
import { inOrder } from "./position";
import { usePageView } from "./pdf/usePageView";
import { pdfSpeech } from "./speech/pdfSpeech";
import type { BookLocation, BookPage, BookViewProps, TocItem } from "./types";

/** The PDF inside the reader frame: reads the file in pieces and keeps the position (page + offset, T08). */
export function PdfView(props: BookViewProps) {
  const { backend, book, t, settings, onSettings, onReady, onToc, onLocation, onError, onExternalLink } = props;
  const read = useCallback((begin: number, end: number) => backend.readBookRange(book.id, begin, end), [backend, book.id]);
  const { status: ocr } = useOcr(backend, book.id);
  // Until it is known whether there are scanned pages, Rust answers for each one.
  const isScanned = ocr?.total !== 0;
  const readOcr = useCallback(async (page: number) => (isScanned ? backend.getOcrPage(book.id, page) : null), [backend, book.id, isScanned]);
  const start = useStartPosition(backend, book.id);
  const [pageView, changePageView] = usePageView(backend, book.id, onError);

  const pageCount = useRef(0);
  const shown = useRef<BookLocation | null>(null);
  const lastSave = useRef<Promise<unknown>>(Promise.resolve());
  const chapters = useRef<Chapter[]>([]);
  const outline = useRef<PdfOutlineItem[] | null>(null);
  const startOf = useRef<StartOf>(() => null);
  const shownOrder = useRef<PdfStep["order"]>(undefined);
  /** Again when the order of reading changes, and with it where each chapter starts. */
  const tellToc = useCallback(() => {
    if (!outline.current) return;
    const toc = tocOf(outline.current, startOf.current);
    chapters.current = chaptersOf(toc);
    onToc(toc);
  }, [onToc]);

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
        goToPlace: (place) => navigation.goTo(positionOf(place)),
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
        showHighlight: (highlight) => {
          const place = placeOfHighlight(highlight);
          const [first] = highlight.anchor && "parts" in highlight.anchor ? highlight.anchor.parts : [];
          if (place) navigation.showHighlight(highlight.id, navigation.above(positionOf(place), first?.rects[0]));
        },
        progressOf: async (places) => places.map((place) => navigation.progressOf(positionOf(place))),
        locate: navigation.locate,
        pagePhoto: navigation.photo,
        speech: pdfSpeech(navigation.pages, book.language),
      });
      startOf.current = navigation.progressOf;
      void navigation.outline().then((items) => {
        outline.current = items;
        tellToc();
        if (shown.current) onLocation(withChapter(shown.current, chapters.current, startOf.current));
      });
    },
    [onReady, tellToc, onLocation, book.language],
  );

  const save = useMemo(() => inOrder((step: ReadingStep) => backend.saveReadingPosition(book.id, step)), [backend, book.id]);
  const moved = useCallback(
    ({ start, end, arrivedBy, has, order, ...step }: PdfStep, pageCount: number) => {
      const progress = step.progress ?? pdfProgress(locatorOf(start), pageCount) ?? 0;
      const visible = { start: locatorOf(start), end: locatorOf(end), ...(has && { has: (place: BookLocator) => has(positionOf(place)) }), ...(order && { order: orderOf(order) }) };
      if (order !== shownOrder.current) {
        shownOrder.current = order;
        tellToc();
      }
      const located = { progress, chapter: null, tocHref: null, page: pageOf(start.page, pageCount), visible };
      shown.current = withChapter(located, chapters.current, startOf.current);
      onLocation(shown.current);
      lastSave.current = save({ cfi: "", progress, ...locatorOf(start), visibleEnd: locatorOf(end), arrivedBy });
      lastSave.current.catch(() => onError("errorPositionNotSaved"));
    },
    [save, onLocation, onError, tellToc],
  );

  // The position waits for the scrolling to stop; the number of the page does not.
  const turned = useCallback(
    (page: number, count: number) => {
      pageCount.current = count;
      if (!shown.current) return;
      const turnedTo = { ...shown.current, progress: page / count, page: pageOf(page, count) };
      shown.current = withChapter(turnedTo, chapters.current, startOf.current);
      onLocation(shown.current);
    },
    [onLocation],
  );

  const failed = useCallback((reason: unknown) => onError(openErrorKey(reason)), [onError]);

  if (start === undefined || !pageView) return null;
  return (
    <PdfScroller
      read={read}
      readOcr={readOcr}
      ocrDone={ocr?.done}
      ocrEnded={ocr?.state === "finished"}
      initialPosition={start}
      onPosition={moved}
      onPage={turned}
      onReady={ready}
      onError={failed}
      onExternalLink={onExternalLink}
      settings={settings}
      onSettings={(next) => onSettings({ ...settings, ...next })}
      pageView={pageView}
      onPageView={changePageView}
      highlights={props.highlights}
      vocabulary={props.vocabulary}
      notes={props.notes}
      onSelection={props.onSelection}
      onAnnotation={props.onAnnotation}
      onHighlightMoved={props.onHighlightMoved}
      onMoved={props.onMoved}
      onLeaving={props.onLeaving}
      onPageClick={props.onPageClick}
      toolbar={props.toolbar}
      onScrollBar={props.onScrollBar}
      onPicking={props.onPicking}
      textWatcher={props.textWatcher}
      textLanguage={props.textLanguage}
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

/** How far into the book a place is, from 0 to 1, as the pages are shown now. */
type StartOf = (place: PdfPosition) => number | null;

/** `href` is "page:offset", and ":x" when the PDF tells how far across; the page is the real one. */
function tocOf(items: PdfOutlineItem[], startOf: StartOf): TocItem[] {
  return items.map(({ label, place, items: subitems }) => {
    const start = place && startOf(place);
    return {
      label,
      href: place ? [place.page, place.offset, place.x ?? []].flat().join(":") : "",
      page: place ? String(place.page + 1) : null,
      subitems: subitems.length > 0 ? tocOf(subitems, startOf) : undefined,
      ...(start !== null && { start }),
    };
  });
}

function placeOf(href: string): PdfPosition | null {
  const [page, offset, x] = href.split(":").map(Number);
  if (!Number.isInteger(page) || !Number.isInteger(offset)) return null;
  return { page: page as number, offset: offset as number, ...(Number.isInteger(x) && { x, isTarget: true }) };
}

function chaptersOf(toc: TocItem[]): Chapter[] {
  return toc.flatMap(({ label, href, subitems }) => {
    const place = placeOf(href);
    return [...(place ? [{ label: label.trim(), href, place }] : []), ...chaptersOf(subitems ?? [])];
  });
}

/** The last entry that starts at or before the top of the screen. */
function withChapter(location: BookLocation, chapters: Chapter[], startOf: StartOf): BookLocation {
  const { progress } = location;
  let current: { chapter: Chapter; start: number } | null = null;
  let chapterEnd = 1;
  for (const chapter of chapters) {
    const start = startOf(chapter.place);
    if (start === null) continue;
    if (start > progress) chapterEnd = Math.min(chapterEnd, start);
    else if (!current || start >= current.start) current = { chapter, start };
  }
  return { ...location, chapter: current?.chapter.label || null, tocHref: current?.chapter.href ?? null, chapterEnd: chapters.length > 0 ? chapterEnd : null };
}

/** The same function for the same order, so that whoever keeps it knows nothing changed. */
const orders = new WeakMap<NonNullable<PdfStep["order"]>, (place: BookLocator) => number>();
function orderOf(order: NonNullable<PdfStep["order"]>) {
  const known = orders.get(order) ?? ((place: BookLocator) => order(positionOf(place)));
  orders.set(order, known);
  return known;
}

const pageOf = (page: number, count: number): BookPage => ({ current: String(page + 1), last: String(count), approximate: false });
const locatorOf = ({ page, ...place }: PdfPosition): BookLocator => ({ segment: page, ...place });
/** Rust leaves `x` out of a place without it. */
const positionOf = ({ segment, offset, x }: BookLocator): PdfPosition => ({ page: segment, offset, ...(x !== undefined && { x }) });

/** `undefined` while loading; `null` for a book never opened. */
function useStartPosition(backend: BookViewProps["backend"], bookId: string) {
  const [start, setStart] = useState<PdfPosition | null | undefined>(undefined);
  useEffect(() => {
    let gone = false;
    backend.getReadingPosition(bookId).then(
      (saved) => {
        if (gone) return;
        setStart(saved && positionOf(saved));
      },
      () => !gone && setStart(null),
    );
    return () => {
      gone = true;
    };
  }, [backend, bookId]);
  return start;
}
