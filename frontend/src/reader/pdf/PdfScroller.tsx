import { type KeyboardEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Messages } from "../../i18n";
import type { OpenPdf, PdfDocument, ReadBytes } from "./engine";
import { buildLayout, nextZoom, type PageSize, type PdfPosition, positionAt, scrollTopFor, visiblePages } from "./layout";
import { PdfControls } from "./PdfControls";
import { PdfPage } from "./PdfPage";
import "./pdf.css";

/** Pages kept drawn above and below the screen, so scrolling does not show blanks. */
const OVERSCAN = 2;
/** The position is reported this long after the scrolling stops. */
export const POSITION_DELAY = 400;

export interface PdfNavigation {
  goTo(page: number): void;
  /** Next (`1`) or previous (`-1`) page. */
  step(direction: 1 | -1): void;
}

export interface PdfScrollerProps {
  read: ReadBytes;
  initialPosition: PdfPosition | null;
  /** On opening and then after each scroll settles. */
  onPosition(position: PdfPosition, pageCount: number): void;
  onReady(navigation: PdfNavigation): void;
  onError(reason: unknown): void;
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
  const { read, initialPosition, onPosition, onReady, onError, zoom: percent, onZoom, t, loadEngine = loadPdfjs } = props;
  const { doc, sizes, setSize } = useDocument(read, loadEngine, onError);
  const scale = percent / 100;
  const layout = useMemo(() => buildLayout(sizes, scale), [sizes, scale]);
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 0 });
  // The place to keep while the layout changes (opening, zoom, a page of another size).
  const anchor = useRef<PdfPosition>(initialPosition ?? { page: 0, offset: 0 });
  const report = useDebouncedPosition(onPosition, sizes.length);

  const measure = useCallback(() => {
    const element = scroller.current;
    if (element) setView({ top: element.scrollTop, height: element.clientHeight });
  }, []);

  const scrollTo = useCallback(
    (position: PdfPosition) => {
      anchor.current = position;
      const element = scroller.current;
      if (!element || layout.tops.length === 0) return;
      element.scrollTop = scrollTopFor(layout, position);
      measure();
    },
    [layout, measure],
  );

  useLayoutEffect(() => scrollTo(anchor.current), [scrollTo]);
  useResize(scroller, measure);

  const navigation = useRef<PdfNavigation | null>(null);
  navigation.current = {
    goTo: (page) => scrollTo({ page: Math.min(Math.max(page, 0), sizes.length - 1), offset: 0 }),
    step: (direction) => navigation.current?.goTo(anchor.current.page + direction),
  };
  useEffect(() => {
    if (!doc) return;
    onReady({ goTo: (page) => navigation.current?.goTo(page), step: (direction) => navigation.current?.step(direction) });
    report.now(anchor.current);
  }, [doc, onReady, report]);

  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    anchor.current = positionAt(layout, element.scrollTop);
    measure();
    report.later(anchor.current);
  };

  const zoom = (direction: 1 | -1 | 0) => onZoom(direction === 0 ? 100 : Math.round(nextZoom(scale, direction) * 100));
  const onKeyDown = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const direction = { "+": 1, "=": 1, "-": -1, "0": 0 }[event.key] as 1 | -1 | 0 | undefined;
    if (direction === undefined) return;
    event.preventDefault();
    zoom(direction);
  };

  const near = visiblePages(layout, view.top, view.height, OVERSCAN);
  const onScreen = visiblePages(layout, view.top, view.height, 0);
  const pages = [];
  for (let index = near.first; doc && index <= near.last; index++) {
    pages.push(
      <PdfPage
        key={index}
        doc={doc}
        index={index}
        top={layout.tops[index] ?? 0}
        width={(sizes[index]?.width ?? 0) * scale}
        height={layout.heights[index] ?? 0}
        scale={scale}
        withText={index >= onScreen.first && index <= onScreen.last}
        label={`${t.page} ${index + 1}`}
        onSize={setSize}
      />,
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      {doc && (
        <div className="flex shrink-0 justify-center border-b border-base-300 px-2 py-1">
          <PdfControls
            page={positionAt(layout, view.top).page}
            pageCount={sizes.length}
            scale={scale}
            onZoom={zoom}
            onGoTo={(page) => navigation.current?.goTo(page)}
            t={t}
          />
        </div>
      )}
      <div
        ref={scroller}
        tabIndex={0}
        aria-label={t.pdfPages}
        className="min-h-0 flex-1 overflow-auto bg-base-200"
        onScroll={onScroll}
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
  const pending = useRef<PdfPosition | null>(null);
  const last = useRef<PdfPosition | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const report = useMemo(() => {
    const send = (position: PdfPosition) => {
      clearTimeout(timer.current);
      pending.current = null;
      if (last.current?.page === position.page && last.current.offset === position.offset) return;
      last.current = position;
      latest.current.onPosition(position, latest.current.pageCount);
    };
    return {
      now: send,
      later: (position: PdfPosition) => {
        pending.current = position;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => send(position), POSITION_DELAY);
      },
      flush: () => pending.current && send(pending.current),
    };
  }, []);
  useEffect(() => () => void report.flush(), [report]);
  return report;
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
