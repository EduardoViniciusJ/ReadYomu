import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { BookNote, Highlight, PageRect } from "../../contracts";
import type { Messages } from "../../i18n";
import type { ShownAnnotation } from "../types";
import type { DrawTask, PdfDocument, PdfLink, PdfPageHandle } from "./engine";
import { addMark, rangeOfOccurrence } from "../textMatch";
import type { PageSize } from "./layout";
import { AreaPicker } from "./AreaPicker";
import { copyImages, free } from "./darkImages";
import type { EnlargedArea } from "./Enlarged";
import { figuresOf } from "./figures";
import { isSideways, type Piece, rectToPage, turnRect } from "./pieces";
import { isShownIn } from "./sheets";
import { PageHighlights, PageNotes } from "./PageAnnotations";

/** A text to mark in a page: its `occurrence`-th place, from 0. */
export interface PdfMark {
  match: string;
  occurrence: number;
}

interface PdfPageProps {
  doc: PdfDocument;
  pieces: Piece[];
  /** Which of the pieces this is. */
  at: number;
  /** In pixels, from the corner of the column. */
  box: { top: number; left: number; width: number; height: number };
  scale: number;
  /** A thin line around it. Two pages side by side have none, like an open book. */
  outlined: boolean;
  /** Drawn a pixel over the left one: between two fractions of a pixel, the background would show as a line. */
  rightOfPair: boolean;
  /** The window is changing size: the drawing stretches until it stops. */
  resizing: boolean;
  /** The colors inverted... */
  dark: boolean;
  /** ...but not the ones of the images. */
  keepImages: boolean;
  /** Only the pages on screen, or with selected text, get a text layer. */
  withText: boolean;
  /** Scanned pages of the book read so far, and whether that is all. */
  ocrDone?: number;
  ocrEnded?: boolean;
  label: string;
  mark: PdfMark | null;
  /** The mark is on screen for the first time. */
  onMarked: (range: Range | Element) => void;
  /** The highlight that blinks. */
  flash: { id: string } | null;
  /** The mark is in the other half of the page. */
  onElsewhere: (page: number, layer: Element, range: Range) => void;
  /** The whole page is on the canvas. */
  onDrawn: (page: number, canvas: HTMLCanvasElement) => void;
  /** The user is marking an area to enlarge. */
  picking: boolean;
  onEnlarge: (area: Omit<EnlargedArea, "turn">) => void;
  /** Its text can be selected and measured. */
  onTextReady: () => void;
  highlights: Highlight[];
  notes: BookNote[];
  onAnnotation: (annotation: ShownAnnotation) => void;
  onLink: (target: PdfLink["target"]) => void;
  /** The mouse is on a link, or left it. */
  onLinkHover?: (target: PdfLink["target"] | null, element: Element) => void;
  t: Messages;
  onSize: (index: number, size: PageSize) => void;
}

/**
 * One page on screen, or a half of it. It has the whole page, turned and moved so that only
 * its part shows: places in the text and in the page are the same in every piece of it.
 * Leaving the screen unmounts it, which frees its canvas.
 */
export function PdfPage(props: PdfPageProps) {
  const { doc, pieces, at, box, outlined, rightOfPair, dark, keepImages, withText, label, mark, onMarked, onElsewhere, onTextReady, onDrawn, picking, onEnlarge, highlights, notes, onAnnotation, onLink, onLinkHover, t, onSize } = props;
  const piece = pieces[at] as Piece;
  const index = piece.page;
  const handle = usePageHandle(doc, index, onSize);
  const links = useLinks(handle, withText);
  const drawnScale = useRef(props.scale);
  if (!props.resizing) drawnScale.current = props.scale;
  const scale = drawnScale.current;
  const canvas = useRef<HTMLCanvasElement>(null);
  const images = useRef<HTMLCanvasElement>(null);
  const withImages = dark && keepImages;
  const text = useRef<HTMLDivElement>(null);
  const [textReady, setTextReady] = useState(false);
  const ocrTurn = useOcrTurn(text, props.ocrDone, props.ocrEnded);
  const [figures, setFigures] = useState<PageRect[]>([]);
  const drawn = useRef(onDrawn);
  drawn.current = onDrawn;
  const shown = useRef<PdfMark | null>(null);

  useEffect(() => {
    const element = canvas.current;
    if (!handle || !element) return;
    const task = handle.draw(scale, element, null, true);
    const stop = run(task);
    const copy = images.current;
    let gone = false;
    task.done.then(
      () => {
        if (gone) return;
        const found = handle.images?.() ?? [];
        if (copy) copyImages(element, copy, found);
        setFigures(figuresOf(found));
        drawn.current(index, element);
      },
      () => {},
    );
    return () => {
      gone = true;
      stop();
      free(element);
      if (copy) free(copy);
    };
  }, [handle, index, scale, withImages]);

  useEffect(() => {
    const element = text.current;
    if (!handle || !element || !withText) return;
    const task = handle.draw(scale, null, element);
    const stop = run(task);
    let gone = false;
    task.done.then(
      () => !gone && setTextReady(true),
      () => {},
    );
    return () => {
      gone = true;
      setTextReady(false);
      stop();
      element.replaceChildren();
    };
  }, [handle, scale, withText, ocrTurn]);

  useEffect(() => {
    const element = text.current;
    if (!element || !textReady) return;
    // While the user selects, it covers the blanks of the page: without it, the
    // selection would jump to the end there (as in pdf.js' own viewer).
    const end = document.createElement("div");
    end.className = "endOfContent";
    element.append(end);
    onTextReady();
    return () => end.remove();
  }, [textReady, onTextReady]);

  useEffect(() => {
    const element = text.current;
    if (!element || !mark || !textReady) return;
    const range = rangeOfOccurrence(element, mark.match, mark.occurrence);
    if (!range) return;
    if (!isShownIn(element, range)) return onElsewhere(index, element, range);
    const takeAway = addMark(range);
    // Zooming marks again, but must not pull the user back.
    if (shown.current !== mark) onMarked(range);
    shown.current = mark;
    return takeAway;
  }, [mark, textReady, onMarked, onElsewhere, index]);

  /** The other half of the page has the same highlight, out of sight. */
  const onFlash = useCallback((line: Element) => isShownIn(line, line) && onMarked(line), [onMarked]);

  // Last, so the drawings above are cancelled before the page is let go.
  useEffect(() => () => handle?.release(), [handle]);

  // React sets these styles through the CSSOM, which the CSP (no inline style) allows.
  return (
    <div
      role="region"
      aria-label={label}
      data-page={index}
      data-half={piece.half ?? undefined}
      className={`absolute ${isWhole(piece) ? "" : "overflow-clip"} ${outlined ? "outline" : ""} ${rightOfPair ? "-ml-px" : ""} ${dark ? "bg-black outline-white/15" : "bg-white outline-border"}`}
      style={box}
    >
      <div data-sheet={piece.turn} className="absolute" style={sheetStyle(piece, box)}>
        <canvas ref={canvas} aria-hidden="true" className={`absolute inset-0 size-full ${dark ? "pdf-inverted" : ""}`} />
        {withImages && <canvas ref={images} aria-hidden="true" className="absolute inset-0 size-full" />}
        <PageHighlights page={index} highlights={highlights} flash={props.flash} onFlash={onFlash} />
        {/* Under the text, which gets the clicks: these are for the keyboard and to tell where they are. */}
        {figures.map((area, at) => (
          <button key={at} type="button" data-figure aria-label={t.enlargeFigure} className="absolute cursor-zoom-in" style={areaStyle(area)} onClick={() => onEnlarge({ page: index, area, isFigure: true })} />
        ))}
        <div ref={text} className="pdf-text-layer" data-text-layer={withText || undefined} data-text-ready={textReady || undefined} />
        {links.map(({ area, target }, at) => (
          <button
            key={at}
            type="button"
            aria-label={typeof target === "string" ? target : t.link}
            title={typeof target === "string" ? target : undefined}
            className="absolute cursor-pointer hover:bg-page-hover"
            style={areaStyle({ x: area.left, y: area.top, w: area.width, h: area.height })}
            onClick={() => onLink(target)}
            onMouseEnter={(event) => event.buttons === 0 && onLinkHover?.(target, event.currentTarget)}
            onMouseLeave={(event) => onLinkHover?.(null, event.currentTarget)}
          />
        ))}
      </div>
      <PageNotes pieces={pieces} index={at} height={box.height} notes={notes} onOpen={onAnnotation} t={t} />
      {picking && <AreaPicker onPick={(area) => onEnlarge({ page: index, area: rectToPage(piece, area), isFigure: false })} />}
    </div>
  );
}

const percent = (fraction: number) => `${fraction * 100}%`;
const areaStyle = ({ x, y, w, h }: PageRect) => ({ left: percent(x), top: percent(y), width: percent(w), height: percent(h) });

const isWhole = ({ area }: Piece) => area.w === 1 && area.h === 1;

/** The whole page, upright and as big as in this piece, turned around its middle and moved until its part is in the box. */
function sheetStyle({ turn, area }: Piece, box: { width: number; height: number }) {
  if (turn === 0 && area.w === 1 && area.h === 1) return { inset: 0 };
  const shown = turnRect(turn, area);
  const [across, down] = [box.width / shown.w, box.height / shown.h];
  const [width, height] = isSideways(turn) ? [down, across] : [across, down];
  const left = across / 2 - width / 2 - shown.x * across;
  const top = down / 2 - height / 2 - shown.y * down;
  return { left, top, width, height, transform: turn === 0 ? undefined : `rotate(${turn}deg)` };
}

/** The links of a page on screen. */
function useLinks(handle: PdfPageHandle | null, wanted: boolean): PdfLink[] {
  const [links, setLinks] = useState<PdfLink[]>([]);
  useEffect(() => {
    if (!handle || !wanted) return;
    let gone = false;
    handle.links().then(
      (found) => !gone && setLinks(found),
      () => {},
    );
    return () => {
      gone = true;
      setLinks([]);
    };
  }, [handle, wanted]);
  return links;
}

function usePageHandle(doc: PdfDocument, index: number, onSize: PdfPageProps["onSize"]) {
  const [handle, setHandle] = useState<PdfPageHandle | null>(null);
  useEffect(() => {
    let gone = false;
    doc.page(index).then(
      (page) => {
        if (gone) return page.release();
        onSize(index, page.size);
        setHandle(page);
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [doc, index, onSize]);
  return handle;
}

/** Changes when the text of the page has to be written again: it may have been read just now. */
function useOcrTurn(text: RefObject<HTMLElement | null>, done = 0, ended = false): number {
  const [turn, setTurn] = useState(0);
  const last = useRef({ done, ended });
  useEffect(() => {
    const before = last.current;
    last.current = { done, ended };
    if (before.done === done && before.ended === ended) return;
    const element = text.current;
    if (!element) return;
    // Read again in another language, it had a text. While selected, it stays.
    const isOld = ended && element.hasAttribute("data-ocr") && document.getSelection()?.isCollapsed !== false;
    if (!element.textContent || isOld) setTurn((turns) => turns + 1);
  }, [text, done, ended]);
  return turn;
}

/** Starts a drawing; the returned function cancels it. A cancelled drawing is not an error. */
function run(task: DrawTask) {
  task.done.catch(() => {});
  return () => task.cancel();
}
