import { type KeyboardEvent, type MouseEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ArrivedBy, NotePlace, PageRect, PdfPageView, ReadingSettings } from "../../contracts";
import type { Messages } from "../../i18n";
import { FLASH_MS } from "../highlightNav/flash";
import type { PdfPages } from "../speech/pdfSpeech";
import type { BookViewControls, BookViewProps } from "../types";
import { PDF_KEYS, pressed } from "../../keys";
import { sideAt } from "../sideClick";
import type { OpenPdf, PdfLink, PdfOutlineItem, ReadBytes, ReadOcr } from "./engine";
import { isSpread, type PdfShape, rowScale } from "./fit";
import { bookLength } from "../bookScale";
import { useUiScale } from "../uiScale";
import { buildLayout, endAt, nextZoom, onlyRow, type PdfPosition, type PdfStep, positionAt, rowOf, scrollTopFor, visiblePages } from "./layout";
import { PreviewPopover } from "../PreviewPopover";
import { useHoverPreview } from "../useHoverPreview";
import { PagePreview } from "./PagePreview";
import { locateInPdf } from "./passage";
import { usePicking } from "./AreaPicker";
import { Enlarged, type EnlargedArea } from "./Enlarged";
import { figureAt } from "./figures";
import { PagesMenu } from "./PagesMenu";
import { PdfControls } from "./PdfControls";
import { photoOf } from "./photo";
import { PdfPage, type PdfMark } from "./PdfPage";
import { isBetween, isUpright, isWhole, placeAt, type PieceSpot, placeAbove, PLAIN_VIEW, progressAt, progressOf, seenUntil, spotOf } from "./pieces";
import { pageIndex, startIn } from "./sheets";
import { turnOf } from "./turns";
import { useEdgeTurns } from "./useEdgeTurns";
import { usePageLabels } from "./usePageLabels";
import { usePdfAnnotations } from "./usePdfAnnotations";
import { usePdfDocument } from "./usePdfDocument";
import { usePieces } from "./usePieces";
import { useReadingOrder } from "./useReadingOrder";
import { usePositionReport } from "./usePositionReport";
import { textAt } from "../translate/textAt";
import { watchText } from "../translate/watchText";
import { useViewport } from "./useViewport";
import "./pdf.css";

/** Pages kept drawn above and below the screen, so scrolling does not show blanks. */
const OVERSCAN = 2;

export type PdfSettings = Pick<ReadingSettings, "pdfFit" | "pdfZoom" | "pdfPages" | "pdfFlow" | "pdfTheme" | "pdfKeepImages" | "clickToTurn">;

type Annotating = Pick<BookViewProps, "highlights" | "notes" | "vocabulary" | "onSelection" | "onAnnotation" | "onHighlightMoved" | "onMoved" | "onLeaving" | "onPageClick" | "toolbar" | "onScrollBar" | "onPicking" | "textWatcher" | "textLanguage">;

export interface PdfNavigation extends PdfMoves, Pick<BookViewControls, "clearSelection" | "focus" | "nextHighlight" | "locate"> {
  /** The PDF's own table of contents; empty when it has none or it cannot be read. */
  outline(): Promise<PdfOutlineItem[]>;
  /** Of the page `position` tells, as it is on screen: turned, without the margins, or half of a sheet. */
  photo(): Promise<Uint8Array>;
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
  /** Where to go for a highlight to be on screen with the lines before it; `line` is its first one. */
  above(position: PdfPosition, line?: PageRect): PdfPosition;
  /** Where a place is in the book, from 0 to 1, as the pages are shown now; null before they are known. */
  progressOf(position: PdfPosition): number | null;
  /** Goes to a highlight and makes it blink. */
  showHighlight(id: string, position: PdfPosition): void;
  /** Next (`1`) or previous (`-1`) page, or pair of pages. */
  step(direction: 1 | -1): void;
  /** One step bigger or smaller than what is on screen. */
  zoom(direction: 1 | -1): void;
}

export interface PdfScrollerProps extends Annotating {
  read: ReadBytes;
  readOcr?: ReadOcr;
  /** Scanned pages read so far, and whether that is all. */
  ocrDone?: number;
  ocrEnded?: boolean;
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
  /** How the pages of this book are shown. */
  pageView?: PdfPageView;
  onPageView?: (view: PdfPageView) => void;
  t: Messages;
  /** Tests inject a fake PDF library. */
  loadEngine?: () => Promise<OpenPdf>;
}

const unchanged = () => {};
const loadPdfjs = () => import("./pdfjs").then((module) => module.openPdf);

/**
 * A PDF in one scrolling column, or one screen at a time; only the pages near the screen exist.
 * The layout is of the pieces of the pages (pieces.ts): in it, a "page" is a piece.
 */
export function PdfScroller(props: PdfScrollerProps) {
  const { read, initialPosition, onPosition, onPage, onReady, onError, onExternalLink, settings, onSettings, notes, onAnnotation, pageView = PLAIN_VIEW, onPageView = unchanged, t, loadEngine = loadPdfjs } = props;
  const { doc, sizes, setSize } = usePdfDocument(read, loadEngine, onError, props.readOcr);
  const { pieces, onDrawn, noMargins } = usePieces(doc, sizes, pageView, onPageView);
  const order = useReadingOrder(pieces);
  const scroller = useRef<HTMLDivElement>(null);
  const { viewport, resizing } = useViewport(scroller);
  const printed = usePageLabels(doc);
  const annotations = usePdfAnnotations(scroller, { ...props, onSelection: (selection) => props.onSelection(selection && printed(selection)) });
  const { clearSelection, nextHighlight } = annotations;
  const [view, setView] = useState<{ top: number; height: number; place: PdfPosition }>({ top: 0, height: 0, place: initialPosition ?? { page: 0, offset: 0 } });
  const current = spotOf(pieces, view.place).piece;
  const [enlarged, setEnlarged] = useState<EnlargedArea | null>(null);
  const [picking, setPicking] = usePicking();
  const { pdfFit: fit, pdfZoom, pdfPages, pdfFlow, clickToTurn } = settings;
  const paged = pdfFlow === "pages";
  const uiScale = useUiScale();
  const shape = useMemo((): PdfShape => ({ fit, zoom: bookLength(pdfZoom, uiScale) / 100, pages: pageView.splitPages ? "one" : pdfPages, uiScale }), [fit, pdfZoom, uiScale, pdfPages, pageView.splitPages]);
  const shownSizes = useMemo(() => pieces.map(({ size }) => size), [pieces]);
  // The second page says more about the book than its cover.
  const spread = isSpread(shape, viewport, shownSizes[1] ?? shownSizes[0]);
  const whole = useMemo(() => buildLayout(shownSizes, rowScale(shape, viewport, spread), spread), [shownSizes, shape, viewport, spread]);
  const row = paged ? rowOf(whole, current) : null;
  const layout = useMemo(() => (row === null ? whole : onlyRow(whole, whole.rows[row]?.first ?? 0)), [whole, row]);
  const scale = layout.scales[current] ?? shape.zoom;
  /** The zoom the user sees: the window enlarges what is drawn. */
  const seenScale = (scale * uiScale) / 100;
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
    if (element) setView({ top: element.scrollTop, height: element.clientHeight, place: anchor.current });
  }, []);

  const scrollTo = useCallback(
    (position: PdfPosition) => {
      anchor.current = position;
      const element = scroller.current;
      if (!element || layout.tops.length === 0) return;
      element.scrollTop = scrollTopFor(layout, inLayout(spotOf(pieces, position)));
      placedAt.current = element.scrollTop;
      measure();
    },
    [layout, pieces, measure],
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
    const [from, to] = [spotOf(pieces, anchor.current), spotIn(endAt(layout, scrollTop + clientHeight))];
    const end = seenUntil(pieces, from, to);
    const piece = pieces[from.piece];
    if (!piece || !order) return { start: upright(anchor.current), end, arrivedBy };
    const shown = { end, arrivedBy, order, has: (place: PdfPosition) => isBetween(pieces, place, from, to) };
    if (isUpright(piece)) return { ...shown, start: upright(anchor.current) };
    return { ...shown, start: placeAt(pieces, from), progress: progressAt(pieces, from) };
  };
  const positionNow = () => onScreenNow.current("reading").start;
  const navigation = useRef<(PdfMoves & Pick<PdfPages, "readTo"> & { turnTo(place: PdfPosition): void }) | null>(null);
  navigation.current = {
    goTo: (place) => {
      jumpTo({ ...place, page: withinBook(place.page) });
      // Already at the end, the scroll does not move and tells nothing.
      report.later(onScreenNow.current("jump"));
    },
    position: () => positionNow(),
    flush: () => void report.flush(),
    show: (page, mark) => {
      setWanted({ page, mark });
      jumpTo({ page: withinBook(page), offset: 0 });
    },
    clearMark: () => setWanted(null),
    above: (place, line) => placeAbove(pieces, place, line),
    progressOf: (place) => progressOf(pieces, place),
    showHighlight: (id, place) => {
      setFlash({ id });
      navigation.current?.goTo(place);
    },
    // Like a step: what it shows counts as read.
    readTo: (page) => {
      jumped.current = false;
      scrollTo({ page: withinBook(page), offset: 0 });
    },
    step: (direction) => {
      const next = whole.rows[Math.max(rowOf(whole, spotOf(pieces, anchor.current).piece) + direction, 0)];
      // Past the last page there is nothing to read.
      if (!next) return;
      jumped.current = false;
      scrollTo(placeAt(pieces, { piece: next.first, down: 0 }));
    },
    turnTo: (place) => scrollTo(placeAt(pieces, { piece: spotOf(pieces, place).piece, down: 0 })),
    zoom: (direction) => onSettings({ pdfFit: "zoom", pdfZoom: Math.round(nextZoom(seenScale, direction) * 100) }),
  };
  /** Goes to the half of the page that has the text. */
  const turnToRange = useCallback((page: number, layer: Element, range: Range) => {
    const at = startIn(layer, range);
    if (at) navigation.current?.turnTo({ page, offset: at.y * 1000, x: at.x * 1000 });
  }, []);
  // Turning to a page of the same size does not scroll, so nothing else would tell.
  const shownRow = useRef(row);
  useEffect(() => {
    if (row === shownRow.current) return;
    shownRow.current = row;
    if (row !== null) report.later(onScreenNow.current(jumped.current ? "jump" : "reading"));
  }, [row, report]);
  // Split or turned, the same place may have another progress, and other things on screen.
  const shownOrder = useRef(order);
  useEffect(() => {
    if (order === shownOrder.current) return;
    shownOrder.current = order;
    if (doc) report.later(onScreenNow.current(jumped.current ? "jump" : "reading"));
  }, [order, doc, report]);
  useEffect(() => {
    if (!doc) return;
    onReady({
      goTo: (position) => navigation.current?.goTo(position),
      position: () => navigation.current?.position() ?? anchor.current,
      flush: () => void report.flush(),
      show: (page, mark) => navigation.current?.show(page, mark),
      clearMark: () => navigation.current?.clearMark(),
      above: (position, line) => navigation.current?.above(position, line) ?? position,
      progressOf: (position) => navigation.current?.progressOf(position) ?? null,
      showHighlight: (id, position) => navigation.current?.showHighlight(id, position),
      step: (direction) => navigation.current?.step(direction),
      zoom: (direction) => navigation.current?.zoom(direction),
      clearSelection,
      focus: () => scroller.current?.focus({ preventScroll: true }),
      nextHighlight,
      locate: (passage) => locateInPdf(doc, passage),
      photo: () => {
        const { pieces: now } = layoutNow.current;
        const piece = now[spotOf(now, anchor.current).piece];
        return photoOf(doc, piece?.page ?? anchor.current.page, piece && isWhole(piece) ? undefined : piece);
      },
      outline: () => doc.outline?.().catch(() => []) ?? Promise.resolve([]),
      pages: {
        element: () => scroller.current,
        count: () => doc.pageCount,
        current: () => anchor.current.page,
        readTo: (page) => navigation.current?.readTo(page),
        turnTo: (page, layer, range) => {
          jumped.current = false;
          turnToRange(page, layer, range);
        },
      },
    });
    report.now(onScreenNow.current("reading"));
  }, [doc, onReady, report, clearSelection, nextHighlight, turnToRange]);

  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    if (element.scrollTop !== placedAt.current) {
      placedAt.current = null;
      jumped.current = false;
      anchor.current = placeAt(pieces, spotIn(positionAt(layout, element.scrollTop)));
    }
    measure();
    annotations.onScrolled();
    report.later(onScreenNow.current(jumped.current ? "jump" : "reading"));
  };

  const pointed = useRef(props);
  pointed.current = props;
  useEffect(() => {
    if (!scroller.current) return;
    const watch = watchText({
      watcher: () => pointed.current.textWatcher,
      find: (page, point) => {
        const text = textAt(page, point, { language: pointed.current.textLanguage ?? null });
        return text && { ...text, place: () => placeOf(text.spot) };
      },
      // A PDF does not tell where a paragraph ends.
      paragraphs: false,
      inside: "[data-text-ready]",
    });
    watch.add(scroller.current);
    return watch.stop;
  }, []);

  const layoutNow = useRef({ layout, pieces });
  layoutNow.current = { layout, pieces };
  /** The top of the page is on screen; a mark further down goes to a third of the way, with the lines before it. */
  const onMarked = useCallback((range: Range | Element) => {
    const element = scroller.current;
    // jsdom has no layout, so no rectangles.
    if (!element || range.getBoundingClientRect === undefined) return;
    const below = range.getBoundingClientRect().top - element.getBoundingClientRect().top;
    if (below >= 0 && below < (element.clientHeight * 2) / 3) return;
    element.scrollTop += below - element.clientHeight / 3;
    placedAt.current = element.scrollTop;
    anchor.current = placeAt(layoutNow.current.pieces, spotIn(positionAt(layoutNow.current.layout, element.scrollTop)));
  }, []);

  /** The half with the mark is another one: once, or the user could never go back to this one. */
  const sought = useRef<PdfMark | null>(null);
  const wantedMark = useRef<PdfMark | null>(null);
  wantedMark.current = wanted?.mark ?? null;
  const onElsewhere = useCallback(
    (page: number, layer: Element, range: Range) => {
      if (sought.current === wantedMark.current) return;
      sought.current = wantedMark.current;
      turnToRange(page, layer, range);
    },
    [turnToRange],
  );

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
    if (annotations.onClick(event)) return;
    const figure = figureAt(event);
    if (figure) return figure.click();
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const side = paged && clickToTurn ? sideAt(event.clientX - left, width) : null;
    if (side) step(side === "left" ? -1 : 1);
    else props.onPageClick?.("single");
  };

  const { onPicking, onScrollBar, toolbar } = props;
  useEffect(() => onPicking?.(picking), [onPicking, picking]);
  // One shows when the zoom makes the page wider than the window.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element) onScrollBar?.(element.offsetHeight - element.clientHeight);
  }, [onScrollBar, layout, viewport]);

  const { shown: preview, hover } = useHoverPreview<PdfPosition>();
  // Another screen: the link may not even be there.
  useEffect(() => hover.close(), [hover, view.top, row, scale, pageView]);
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
    if (sizes.length > 0) onPage(view.place.page, sizes.length);
  }, [view.place.page, sizes.length, onPage]);

  const near = visiblePages(layout, view.top, view.height, spread ? OVERSCAN / 2 : OVERSCAN);
  const onScreen = visiblePages(layout, view.top, view.height, 0);
  const isVisible = (index: number) => index >= onScreen.first && index <= onScreen.last;
  const dark = settings.pdfTheme === "dark";
  const held = new Set(annotations.held);
  const isHeld = (index: number) => held.has(pieces[index]?.page ?? -1);
  const drawn = new Set(held.size > 0 ? pieces.flatMap((_, index) => (isHeld(index) ? [index] : [])) : []);
  for (let index = near.first; index <= near.last; index++) drawn.add(index);
  const pages = [];
  for (const index of Array.from(drawn).sort((a, b) => a - b)) {
    if (!doc) break;
    const [top, left] = [layout.tops[index], layout.lefts[index]];
    // While turning pages, only the ones of this screen have a place.
    const piece = pieces[index];
    if (top === undefined || left === undefined || !piece) continue;
    const row = layout.rows[rowOf(layout, index)];
    pages.push(
      <PdfPage
        key={`${piece.page}${piece.half ?? ""}`}
        doc={doc}
        pieces={pieces}
        at={index}
        box={{ top, left, width: layout.widths[index] ?? 0, height: layout.heights[index] ?? 0 }}
        ocrDone={props.ocrDone}
        ocrEnded={props.ocrEnded}
        outlined={!spread}
        rightOfPair={spread && index === row?.last && index !== row.first}
        scale={layout.scales[index] ?? 1}
        resizing={resizing}
        dark={dark}
        keepImages={settings.pdfKeepImages}
        withText={isVisible(index) || isHeld(index)}
        label={`${t.page} ${piece.page + 1}${piece.half ? (piece.half === "first" ? " (1/2)" : " (2/2)") : ""}`}
        mark={wanted?.page === piece.page ? wanted.mark : null}
        onMarked={onMarked}
        flash={flash}
        onElsewhere={onElsewhere}
        onDrawn={onDrawn}
        picking={picking}
        onEnlarge={(area) => {
          setPicking(false);
          setEnlarged({ ...area, turn: turnOf(pageView, area.page) });
        }}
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

  const tools = doc && (
    <div className="flex min-h-10 shrink-0 flex-wrap items-center justify-center gap-2 border-b border-border px-2 py-1">
      <PdfControls fit={fit} scale={seenScale} onFit={(pdfFit) => onSettings({ pdfFit })} onZoom={(direction) => navigation.current?.zoom(direction)} onReset={() => onSettings({ pdfFit: "zoom", pdfZoom: 100 })} t={t} />
      <PagesMenu view={pageView} onView={onPageView} page={view.place.page} noMargins={noMargins} picking={picking} onPicking={setPicking} t={t} />
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      {toolbar ? createPortal(tools, toolbar) : tools}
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
        onDoubleClick={() => props.onPageClick?.("double")}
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
      {doc && enlarged && (
        <Enlarged {...enlarged} doc={doc} inverted={dark && !(enlarged.isFigure && settings.pdfKeepImages)} onClose={() => setEnlarged(null)} t={t} />
      )}
    </div>
  );
}

/** Where a range of the text of a page is in the book. */
function placeOf(range: Range): NotePlace | null {
  const layer = range.startContainer.parentElement?.closest("[data-text-ready]");
  const page = layer?.closest("[data-page]");
  if (!layer || !page) return null;
  const at = startIn(layer, range);
  const segment = pageIndex(page);
  return at && { segment, offset: Math.round(at.y * 1000), anchor: { page: segment, y: at.y, x: at.x } };
}

/** In the layout, a spot is a "page" and thousandths of it. */
const inLayout = ({ piece, down }: PieceSpot): PdfPosition => ({ page: piece, offset: Math.round(down * 1000) });
const spotIn = ({ page, offset }: PdfPosition): PieceSpot => ({ piece: page, down: offset / 1000 });
/** In a whole, upright page the height says it all. */
const upright = ({ page, offset }: PdfPosition): PdfPosition => ({ page, offset });
