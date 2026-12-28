import { type KeyboardEvent, type MouseEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ArrivedBy, ReadingSettings } from "../../contracts";
import type { Messages } from "../../i18n";
import { FLASH_MS } from "../highlightNav/flash";
import type { PdfPages } from "../speech/pdfSpeech";
import type { BookViewControls, BookViewProps } from "../types";
import { PDF_KEYS, pressed } from "../../keys";
import { sideAt } from "../sideClick";
import type { OpenPdf, PdfLink, PdfOutlineItem, ReadBytes } from "./engine";
import { isSpread, type PdfShape, rowScale } from "./fit";
import { buildLayout, endAt, nextZoom, onlyRow, type PdfPosition, type PdfStep, positionAt, rowOf, scrollTopFor, visiblePages } from "./layout";
import { PreviewPopover } from "../PreviewPopover";
import { useHoverPreview } from "../useHoverPreview";
import { PagePreview } from "./PagePreview";
import { locateInPdf } from "./passage";
import { PdfControls } from "./PdfControls";
import { PdfPage, type PdfMark } from "./PdfPage";
import { useEdgeTurns } from "./useEdgeTurns";
import { usePdfAnnotations } from "./usePdfAnnotations";
import { usePdfDocument } from "./usePdfDocument";
import { usePositionReport } from "./usePositionReport";
import { useViewport } from "./useViewport";
import "./pdf.css";

/** Pages kept drawn above and below the screen, so scrolling does not show blanks. */
const OVERSCAN = 2;

export type PdfSettings = Pick<ReadingSettings, "pdfFit" | "pdfZoom" | "pdfPages" | "pdfFlow" | "pdfTheme" | "pdfKeepImages" | "clickToTurn">;

type Annotating = Pick<BookViewProps, "highlights" | "notes" | "onSelection" | "onAnnotation" | "onHighlightMoved" | "onMoved" | "onLeaving">;

export interface PdfNavigation extends PdfMoves, Pick<BookViewControls, "clearSelection" | "focus" | "nextHighlight" | "locate"> {
  /** The PDF's own table of contents; empty when it has none or it cannot be read. */
  outline(): Promise<PdfOutlineItem[]>;
  /** For reading aloud. */
  pages: PdfPages;
}

interface PdfMoves {
  goTo(position: PdfPosition): void;
  position(): PdfPosition;
  /** Reports a position still waiting for the scrolling to settle. */
  flush(): void;
  /** Goes to a page and, once its text is there, to the mark in it. */
  show(page: number, mark: PdfMark): void;
  clearMark(): void;
  /** Goes to a highlight and makes it blink. */
  showHighlight(id: string, position: PdfPosition): void;
  /** Next (`1`) or previous (`-1`) page, or pair of pages. */
  step(direction: 1 | -1): void;
  /** One step bigger or smaller than what is on screen. */
  zoom(direction: 1 | -1): void;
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
  settings: PdfSettings;
  onSettings(next: Partial<PdfSettings>): void;
  t: Messages;
  /** Tests inject a fake PDF library. */
  loadEngine?: () => Promise<OpenPdf>;
}

const loadPdfjs = () => import("./pdfjs").then((module) => module.openPdf);

/** A PDF in one scrolling column, or one screen at a time; only the pages near the screen exist. */
export function PdfScroller(props: PdfScrollerProps) {
  const { read, initialPosition, onPosition, onPage, onReady, onError, onExternalLink, settings, onSettings, notes, onAnnotation, t, loadEngine = loadPdfjs } = props;
  const { doc, sizes, setSize } = usePdfDocument(read, loadEngine, onError);
  const scroller = useRef<HTMLDivElement>(null);
  const { viewport, resizing } = useViewport(scroller);
  const annotations = usePdfAnnotations(scroller, props);
  const { clearSelection, nextHighlight } = annotations;
  const [view, setView] = useState({ top: 0, height: 0, page: initialPosition?.page ?? 0 });
  const { pdfFit: fit, pdfZoom, pdfPages, pdfFlow, clickToTurn } = settings;
  const paged = pdfFlow === "pages";
  const shape = useMemo((): PdfShape => ({ fit, zoom: pdfZoom / 100, pages: pdfPages }), [fit, pdfZoom, pdfPages]);
  // The second page says more about the book than its cover.
  const spread = isSpread(shape, viewport, sizes[1] ?? sizes[0]);
  const whole = useMemo(() => buildLayout(sizes, rowScale(shape, viewport, spread), spread), [sizes, shape, viewport, spread]);
  const row = paged ? rowOf(whole, view.page) : null;
  const layout = useMemo(() => (row === null ? whole : onlyRow(whole, whole.rows[row]?.first ?? 0)), [whole, row]);
  const scale = layout.scales[view.page] ?? shape.zoom;
  // The place to keep while the layout changes (opening, zoom, a page of another size).
  const anchor = useRef<PdfPosition>(initialPosition ?? { page: 0, offset: 0 });
  const report = usePositionReport(onPosition, sizes.length);
  // Where the app left the scroll. While it stays there, the user has not scrolled, and the
  // place is the one asked for: the last pages may not even reach the top of the screen.
  const placedAt = useRef<number | null>(null);
  /** The app went there because of a jump, not of reading. */
  const jumped = useRef(false);
  const [wanted, setWanted] = useState<{ page: number; mark: PdfMark } | null>(null);
  const [flash, setFlash] = useState<{ id: string } | null>(null);
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);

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
      placedAt.current = element.scrollTop;
      measure();
    },
    [layout, measure],
  );

  const jumpTo = (position: PdfPosition) => {
    jumped.current = true;
    scrollTo(position);
  };

  // The window, the zoom or a page measured late only adjust the place.
  useLayoutEffect(() => scrollTo(anchor.current), [scrollTo]);

  const withinBook = (page: number) => Math.min(Math.max(page, 0), sizes.length - 1);
  const onScreenNow = useRef((arrivedBy: ArrivedBy): PdfStep => ({ start: anchor.current, end: anchor.current, arrivedBy }));
  onScreenNow.current = (arrivedBy) => {
    const { scrollTop = 0, clientHeight = 0 } = scroller.current ?? {};
    const bottom = endAt(layout, scrollTop + clientHeight);
    return { start: anchor.current, end: isBefore(bottom, anchor.current) ? anchor.current : bottom, arrivedBy };
  };
  const navigation = useRef<(PdfMoves & { readTo(page: number): void }) | null>(null);
  navigation.current = {
    goTo: ({ page, offset }) => {
      jumpTo({ page: withinBook(page), offset });
      // Already at the end, the scroll does not move and tells nothing.
      report.later(onScreenNow.current("jump"));
    },
    position: () => anchor.current,
    flush: () => void report.flush(),
    show: (page, mark) => {
      setWanted({ page, mark });
      jumpTo({ page: withinBook(page), offset: 0 });
    },
    clearMark: () => setWanted(null),
    showHighlight: (id, { page, offset }) => {
      setFlash({ id });
      navigation.current?.goTo({ page, offset });
    },
    // Like a step: what it shows counts as read.
    readTo: (page) => {
      jumped.current = false;
      scrollTo({ page: withinBook(page), offset: 0 });
    },
    step: (direction) => {
      const next = whole.rows[Math.max(rowOf(whole, anchor.current.page) + direction, 0)];
      // Past the last page there is nothing to read.
      if (!next) return;
      jumped.current = false;
      scrollTo({ page: next.first, offset: 0 });
    },
    zoom: (direction) => onSettings({ pdfFit: "zoom", pdfZoom: Math.round(nextZoom(scale, direction) * 100) }),
  };
  // Turning to a page of the same size does not scroll, so nothing else would tell.
  const shownRow = useRef(row);
  useEffect(() => {
    if (row === shownRow.current) return;
    shownRow.current = row;
    if (row !== null) report.later(onScreenNow.current(jumped.current ? "jump" : "reading"));
  }, [row, report]);
  useEffect(() => {
    if (!doc) return;
    onReady({
      goTo: (position) => navigation.current?.goTo(position),
      position: () => anchor.current,
      flush: () => void report.flush(),
      show: (page, mark) => navigation.current?.show(page, mark),
      clearMark: () => navigation.current?.clearMark(),
      showHighlight: (id, position) => navigation.current?.showHighlight(id, position),
      step: (direction) => navigation.current?.step(direction),
      zoom: (direction) => navigation.current?.zoom(direction),
      clearSelection,
      focus: () => scroller.current?.focus({ preventScroll: true }),
      nextHighlight,
      locate: (passage) => locateInPdf(doc, passage),
      outline: () => doc.outline?.().catch(() => []) ?? Promise.resolve([]),
      pages: {
        element: () => scroller.current,
        count: () => doc.pageCount,
        current: () => anchor.current.page,
        readTo: (page) => navigation.current?.readTo(page),
      },
    });
    report.now(onScreenNow.current("reading"));
  }, [doc, onReady, report, clearSelection, nextHighlight]);

  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    if (element.scrollTop !== placedAt.current) {
      placedAt.current = null;
      jumped.current = false;
      anchor.current = positionAt(layout, element.scrollTop);
    }
    measure();
    annotations.onScrolled();
    report.later(onScreenNow.current(jumped.current ? "jump" : "reading"));
  };

  const layoutNow = useRef(layout);
  layoutNow.current = layout;
  /** The top of the page is on screen; a mark further down goes to a third of the way, with the lines before it. */
  const onMarked = useCallback((range: Range | Element) => {
    const element = scroller.current;
    // jsdom has no layout, so no rectangles.
    if (!element || range.getBoundingClientRect === undefined) return;
    const below = range.getBoundingClientRect().top - element.getBoundingClientRect().top;
    if (below >= 0 && below < (element.clientHeight * 2) / 3) return;
    element.scrollTop += below - element.clientHeight / 3;
    placedAt.current = element.scrollTop;
    anchor.current = positionAt(layoutNow.current, element.scrollTop);
  }, []);

  /** By the user's hand, on the page itself. */
  const step = (direction: 1 | -1) => {
    props.onMoved?.();
    navigation.current?.step(direction);
  };
  const turns = useEdgeTurns(scroller, paged, step);
  const onKeyDown = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey)) return turns.onKeyDown(event);
    if (event.altKey) return;
    const direction = pressed(PDF_KEYS.zoomIn, event) ? 1 : pressed(PDF_KEYS.zoomOut, event) ? -1 : pressed(PDF_KEYS.zoomReset, event) ? 0 : null;
    if (direction === null) return;
    event.preventDefault();
    if (direction === 0) onSettings({ pdfFit: "page" });
    else navigation.current?.zoom(direction);
  };
  const onClick = (event: MouseEvent) => {
    if (annotations.onClick(event) || !paged || !clickToTurn) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const side = sideAt(event.clientX - left, width);
    if (side) step(side === "left" ? -1 : 1);
  };

  const { shown: preview, hover } = useHoverPreview<PdfPosition>();
  // Another screen: the link may not even be there.
  useEffect(() => hover.close(), [hover, view.top, row, scale]);
  const onLinkHover = (target: PdfLink["target"] | null, element: Element) => {
    // A web address has its own on the title of the link.
    if (target === null || typeof target === "string") return hover.out();
    hover.over(target, () => element.getBoundingClientRect(), target);
  };
  const follow = async (target: PdfLink["target"]) => {
    hover.close();
    if (typeof target === "string") return onExternalLink(target);
    const place = await target();
    if (!place) return;
    props.onLeaving?.();
    navigation.current?.goTo(place);
  };

  useEffect(() => {
    if (sizes.length > 0) onPage(view.page, sizes.length);
  }, [view.page, sizes.length, onPage]);

  const near = visiblePages(layout, view.top, view.height, spread ? OVERSCAN / 2 : OVERSCAN);
  const onScreen = visiblePages(layout, view.top, view.height, 0);
  const isVisible = (index: number) => index >= onScreen.first && index <= onScreen.last;
  const dark = settings.pdfTheme === "dark";
  const drawn = new Set(annotations.held);
  for (let index = near.first; index <= near.last; index++) drawn.add(index);
  const pages = [];
  for (const index of Array.from(drawn).sort((a, b) => a - b)) {
    if (!doc) break;
    const [top, left] = [layout.tops[index], layout.lefts[index]];
    // While turning pages, only the ones of this screen have a place.
    if (top === undefined || left === undefined) continue;
    const row = layout.rows[rowOf(layout, index)];
    pages.push(
      <PdfPage
        key={index}
        doc={doc}
        index={index}
        box={{ top, left, width: layout.widths[index] ?? 0, height: layout.heights[index] ?? 0 }}
        outlined={!spread}
        rightOfPair={spread && index === row?.last && index !== row.first}
        scale={layout.scales[index] ?? 1}
        resizing={resizing}
        dark={dark}
        keepImages={settings.pdfKeepImages}
        withText={isVisible(index) || annotations.held.includes(index)}
        label={`${t.page} ${index + 1}`}
        mark={wanted?.page === index ? wanted.mark : null}
        onMarked={onMarked}
        flash={flash}
        onTextReady={annotations.onTextReady}
        highlights={props.highlights}
        notes={notes}
        onAnnotation={onAnnotation}
        onLink={(target) => void follow(target)}
        onLinkHover={onLinkHover}
        t={t}
        onSize={setSize}
      />,
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      {doc && (
        <div className="flex shrink-0 justify-center border-b border-border px-2 py-1">
          <PdfControls fit={fit} scale={scale} onFit={(pdfFit) => onSettings({ pdfFit })} onZoom={(direction) => navigation.current?.zoom(direction)} onReset={() => onSettings({ pdfFit: "zoom", pdfZoom: 100 })} t={t} />
        </div>
      )}
      <div
        ref={scroller}
        tabIndex={0}
        aria-label={t.pdfPages}
        // The highlights of a dark page need the colors of a dark page.
        data-page-theme={dark ? "dark" : undefined}
        className={`flex min-h-0 flex-1 overflow-auto ${dark ? "pdf-dark" : "bg-muted"} ${paged ? "" : "[scrollbar-gutter:stable]"}`}
        onScroll={onScroll}
        onWheel={turns.onWheel}
        onClick={onClick}
      >
        {/* React sets these sizes through the CSSOM, which the CSP (no inline style) allows. */}
        <div className="relative m-auto shrink-0" style={{ height: layout.total, width: layout.width }}>
          {pages}
        </div>
      </div>
      {doc && preview && (
        <PreviewPopover rect={preview.rect} hover={hover} t={t}>
          <PagePreview doc={doc} place={preview.content} dark={dark} t={t} />
        </PreviewPopover>
      )}
    </div>
  );
}

function isBefore(a: PdfPosition, b: PdfPosition) {
  return a.page < b.page || (a.page === b.page && a.offset < b.offset);
}
