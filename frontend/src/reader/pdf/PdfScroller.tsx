import { type KeyboardEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ArrivedBy } from "../../contracts";
import type { Messages } from "../../i18n";
import type { BookViewControls, BookViewProps } from "../types";
import type { OpenPdf, PdfDocument, PdfLink, PdfOutlineItem, ReadBytes } from "./engine";
import { buildLayout, nextZoom, type PageSize, type PdfPosition, type PdfStep, positionAt, scrollTopFor, visiblePages } from "./layout";
import { PdfControls } from "./PdfControls";
import { PdfPage, type PdfMark } from "./PdfPage";
import { usePdfAnnotations } from "./usePdfAnnotations";
import "./pdf.css";

/** Pages kept drawn above and below the screen, so scrolling does not show blanks. */
const OVERSCAN = 2;
/** The position is reported this long after the scrolling stops. */
export const POSITION_DELAY = 400;

type Annotating = Pick<BookViewProps, "highlights" | "notes" | "onSelection" | "onAnnotation" | "onHighlightMoved">;

export interface PdfNavigation extends PdfMoves, Pick<BookViewControls, "clearSelection" | "focus" | "nextHighlight"> {
  /** The PDF's own table of contents; empty when it has none or it cannot be read. */
  outline(): Promise<PdfOutlineItem[]>;
}

interface PdfMoves {
  goTo(position: PdfPosition): void;
  position(): PdfPosition;
  /** Reports a position still waiting for the scrolling to settle. */
  flush(): void;
  /** Goes to a page and, once its text is there, to the mark in it. */
  show(page: number, mark: PdfMark): void;
  clearMark(): void;
  /** Next (`1`) or previous (`-1`) page. */
  step(direction: 1 | -1): void;
}

export interface PdfScrollerProps extends Annotating {
  read: ReadBytes;
  initialPosition: PdfPosition | null;
  /** On opening and then after each scroll settles. */
  onPosition(step: PdfStep, pageCount: number): void;
  /** The page at the top of the screen, counted from 0, while the user scrolls. */
  onPage(page: number, pageCount: number): void;
  onReady(navigation: PdfNavigation): void;
  onError(reason: unknown): void;
  onExternalLink(href: string): void;
  /** Percent. */
  zoom: number;
  onZoom(percent: number): void;
  t: Messages;
  /** Tests inject a fake PDF library. */
  loadEngine?: () => Promise<OpenPdf>;
}

const loadPdfjs = () => import("./pdfjs").then((module) => module.openPdf);

/** A PDF in one scrolling column; only the pages near the screen exist. */
export function PdfScroller(props: PdfScrollerProps) {
  const { read, initialPosition, onPosition, onPage, onReady, onError, onExternalLink, zoom: percent, onZoom, notes, onAnnotation, t, loadEngine = loadPdfjs } = props;
  const { doc, sizes, setSize } = useDocument(read, loadEngine, onError);
  const scale = percent / 100;
  const layout = useMemo(() => buildLayout(sizes, scale), [sizes, scale]);
  const scroller = useRef<HTMLDivElement>(null);
  const annotations = usePdfAnnotations(scroller, props);
  const { clearSelection, nextHighlight } = annotations;
  const [view, setView] = useState({ top: 0, height: 0, page: 0 });
  // The place to keep while the layout changes (opening, zoom, a page of another size).
  const anchor = useRef<PdfPosition>(initialPosition ?? { page: 0, offset: 0 });
  const report = useDebouncedPosition(onPosition, sizes.length);
  // Where a jump left the scroll. While it stays there, the user has not scrolled.
  const jumpedTo = useRef<number | null>(null);
  // The place asked for, until the user scrolls: the last pages may not reach the top of the screen.
  const asked = useRef<PdfPosition | null>(null);
  const [wanted, setWanted] = useState<{ page: number; mark: PdfMark } | null>(null);

  const measure = useCallback(() => {
    const element = scroller.current;
    if (element) setView({ top: element.scrollTop, height: element.clientHeight, page: anchor.current.page });
  }, []);

  const scrollTo = useCallback(
    (position: PdfPosition) => {
      anchor.current = position;
      const element = scroller.current;
      if (!element || layout.tops.length === 0) return;
      element.scrollTop = scrollTopFor(layout, position);
      // A zoom or a page measured late only adjusts the jump.
      if (jumpedTo.current !== null) jumpedTo.current = element.scrollTop;
      measure();
    },
    [layout, measure],
  );

  const jumpTo = (position: PdfPosition) => {
    scrollTo(position);
    jumpedTo.current = scroller.current?.scrollTop ?? null;
  };

  useLayoutEffect(() => scrollTo(anchor.current), [scrollTo]);
  useResize(scroller, measure);

  const withinBook = (page: number) => Math.min(Math.max(page, 0), sizes.length - 1);
  const onScreenNow = useRef((arrivedBy: ArrivedBy): PdfStep => ({ start: anchor.current, end: anchor.current, arrivedBy }));
  onScreenNow.current = (arrivedBy) => {
    const { scrollTop = 0, clientHeight = 0 } = scroller.current ?? {};
    const bottom = positionAt(layout, scrollTop + clientHeight);
    return { start: anchor.current, end: isBefore(bottom, anchor.current) ? anchor.current : bottom, arrivedBy };
  };
  const navigation = useRef<PdfMoves | null>(null);
  navigation.current = {
    goTo: ({ page, offset }) => {
      asked.current = { page: withinBook(page), offset };
      jumpTo(asked.current);
      // Already at the end, the scroll does not move and tells nothing.
      report.later(onScreenNow.current("jump"));
    },
    position: () => anchor.current,
    flush: () => void report.flush(),
    show: (page, mark) => {
      asked.current = null;
      setWanted({ page, mark });
      jumpTo({ page: withinBook(page), offset: 0 });
    },
    clearMark: () => setWanted(null),
    step: (direction) => {
      jumpedTo.current = null;
      asked.current = null;
      scrollTo({ page: withinBook(anchor.current.page + direction), offset: 0 });
    },
  };
  useEffect(() => {
    if (!doc) return;
    onReady({
      goTo: (position) => navigation.current?.goTo(position),
      position: () => anchor.current,
      flush: () => void report.flush(),
      show: (page, mark) => navigation.current?.show(page, mark),
      clearMark: () => navigation.current?.clearMark(),
      step: (direction) => navigation.current?.step(direction),
      clearSelection,
      focus: () => scroller.current?.focus({ preventScroll: true }),
      nextHighlight,
      outline: () => doc.outline?.().catch(() => []) ?? Promise.resolve([]),
    });
    report.now(onScreenNow.current("reading"));
  }, [doc, onReady, report, clearSelection, nextHighlight]);

  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    if (element.scrollTop !== jumpedTo.current) {
      jumpedTo.current = null;
      asked.current = null;
    }
    anchor.current = asked.current ?? positionAt(layout, element.scrollTop);
    measure();
    annotations.onScrolled();
    report.later(onScreenNow.current(jumpedTo.current === null ? "reading" : "jump"));
  };

  /** The top of the page is on screen; a mark further down goes to a third of the way, with the lines before it. */
  const onMarked = useCallback((range: Range) => {
    const element = scroller.current;
    // jsdom has no layout, so no rectangles.
    if (!element || range.getBoundingClientRect === undefined) return;
    const below = range.getBoundingClientRect().top - element.getBoundingClientRect().top;
    if (below >= 0 && below < (element.clientHeight * 2) / 3) return;
    asked.current = null;
    element.scrollTop += below - element.clientHeight / 3;
    jumpedTo.current = element.scrollTop;
  }, []);

  const zoom = (direction: 1 | -1 | 0) => onZoom(direction === 0 ? 100 : Math.round(nextZoom(scale, direction) * 100));
  const onKeyDown = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const direction = { "+": 1, "=": 1, "-": -1, "0": 0 }[event.key] as 1 | -1 | 0 | undefined;
    if (direction === undefined) return;
    event.preventDefault();
    zoom(direction);
  };

  const follow = async (target: PdfLink["target"]) => {
    if (typeof target === "string") return onExternalLink(target);
    const place = await target();
    if (place) navigation.current?.goTo(place);
  };

  useEffect(() => {
    if (sizes.length > 0) onPage(view.page, sizes.length);
  }, [view.page, sizes.length, onPage]);

  const near = visiblePages(layout, view.top, view.height, OVERSCAN);
  const onScreen = visiblePages(layout, view.top, view.height, 0);
  const isVisible = (index: number) => index >= onScreen.first && index <= onScreen.last;
  const drawn = new Set(annotations.held);
  for (let index = near.first; index <= near.last; index++) drawn.add(index);
  const pages = [];
  for (const index of Array.from(drawn).sort((a, b) => a - b)) {
    if (!doc) break;
    pages.push(
      <PdfPage
        key={index}
        doc={doc}
        index={index}
        top={layout.tops[index] ?? 0}
        width={(sizes[index]?.width ?? 0) * scale}
        height={layout.heights[index] ?? 0}
        scale={scale}
        withText={isVisible(index) || annotations.held.includes(index)}
        label={`${t.page} ${index + 1}`}
        mark={wanted?.page === index ? wanted.mark : null}
        onMarked={onMarked}
        onTextReady={annotations.onTextReady}
        highlights={props.highlights}
        notes={notes}
        onAnnotation={onAnnotation}
        onLink={(target) => void follow(target)}
        t={t}
        onSize={setSize}
      />,
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      {doc && (
        <div className="flex shrink-0 justify-center border-b border-base-300 px-2 py-1 in-data-focus-mode:hidden">
          <PdfControls scale={scale} onZoom={zoom} t={t} />
        </div>
      )}
      <div
        ref={scroller}
        tabIndex={0}
        aria-label={t.pdfPages}
        className="min-h-0 flex-1 overflow-auto bg-base-200"
        onScroll={onScroll}
        onClick={annotations.onClick}
      >
        {/* React sets these sizes through the CSSOM, which the CSP (no inline style) allows. */}
        <div className="relative mx-auto" style={{ height: layout.total, width: layout.width }}>
          {pages}
        </div>
      </div>
    </div>
  );
}

/** Opens the PDF and keeps the size of every page (the first page's until a page says otherwise). */
function useDocument(read: ReadBytes, loadEngine: () => Promise<OpenPdf>, onError: (reason: unknown) => void) {
  const [doc, setDoc] = useState<PdfDocument | null>(null);
  const [sizes, setSizes] = useState<PageSize[]>([]);
  const failed = useRef(onError);
  failed.current = onError;

  useEffect(() => {
    let gone = false;
    let close = () => {};
    const fail = (reason: unknown) => {
      if (!gone) failed.current(reason);
    };
    (async () => {
      const open = await loadEngine();
      if (gone) return;
      const task = open(read, fail);
      close = () => void task.destroy();
      const opened = await task.promise;
      const first = await opened.page(0);
      if (gone) return;
      setSizes(Array.from({ length: opened.pageCount }, () => first.size));
      setDoc(opened);
    })().catch(fail);
    return () => {
      gone = true;
      close();
      setDoc(null);
      setSizes([]);
    };
  }, [read, loadEngine]);

  const setSize = useCallback((index: number, size: PageSize) => {
    setSizes((current) => {
      const old = current[index];
      if (!old || (old.width === size.width && old.height === size.height)) return current;
      const next = [...current];
      next[index] = size;
      return next;
    });
  }, []);
  return { doc, sizes, setSize };
}

/** `later` waits for the scrolling to settle; a change still pending is sent when the view closes. */
function useDebouncedPosition(onPosition: PdfScrollerProps["onPosition"], pageCount: number) {
  const latest = useRef({ onPosition, pageCount });
  latest.current = { onPosition, pageCount };
  const pending = useRef<PdfStep | null>(null);
  const last = useRef<PdfPosition | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const report = useMemo(() => {
    const send = (step: PdfStep) => {
      clearTimeout(timer.current);
      pending.current = null;
      const { start } = step;
      if (last.current?.page === start.page && last.current.offset === start.offset) return;
      last.current = start;
      latest.current.onPosition(step, latest.current.pageCount);
    };
    return {
      now: send,
      later: (step: PdfStep) => {
        // Reading and jumping never mix in one report: only the first counts as read.
        if (pending.current && pending.current.arrivedBy !== step.arrivedBy) send(pending.current);
        pending.current = step;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => send(step), POSITION_DELAY);
      },
      flush: () => pending.current && send(pending.current),
    };
  }, []);
  useEffect(() => () => void report.flush(), [report]);
  return report;
}

function isBefore(a: PdfPosition, b: PdfPosition) {
  return a.page < b.page || (a.page === b.page && a.offset < b.offset);
}

/** Measures again when the scroller changes size (window, side panel). */
function useResize(element: { current: HTMLElement | null }, measure: () => void) {
  useEffect(() => {
    const target = element.current;
    if (!target || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    return () => observer.disconnect();
  }, [element, measure]);
}
