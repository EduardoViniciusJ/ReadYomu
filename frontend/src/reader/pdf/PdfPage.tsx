import { useEffect, useRef, useState } from "react";
import type { BookNote, Highlight } from "../../contracts";
import type { Messages } from "../../i18n";
import type { ShownAnnotation } from "../types";
import type { DrawTask, PdfDocument, PdfLink, PdfPageHandle } from "./engine";
import { clearMark, markRange, rangeOfOccurrence } from "../textMatch";
import type { PageSize } from "./layout";
import { copyImages, free } from "./darkImages";
import { PageHighlights, PageNotes } from "./PageAnnotations";

/** A text to mark in a page: its `occurrence`-th place, from 0. */
export interface PdfMark {
  match: string;
  occurrence: number;
}

interface PdfPageProps {
  doc: PdfDocument;
  index: number;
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
  label: string;
  mark: PdfMark | null;
  /** The mark is on screen for the first time. */
  onMarked: (range: Range | Element) => void;
  /** The highlight that blinks. */
  flash: { id: string } | null;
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

/** One page on screen. Leaving the screen unmounts it, which frees its canvas. */
export function PdfPage(props: PdfPageProps) {
  const { doc, index, box, outlined, rightOfPair, dark, keepImages, withText, label, mark, onMarked, onTextReady, highlights, notes, onAnnotation, onLink, onLinkHover, t, onSize } = props;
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
  const shown = useRef<PdfMark | null>(null);

  useEffect(() => {
    const element = canvas.current;
    if (!handle || !element) return;
    const task = handle.draw(scale, element, null, withImages);
    const stop = run(task);
    const copy = images.current;
    let gone = false;
    task.done.then(
      () => !gone && copy && copyImages(element, copy, handle.images?.() ?? []),
      () => {},
    );
    return () => {
      gone = true;
      stop();
      free(element);
      if (copy) free(copy);
    };
  }, [handle, scale, withImages]);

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
  }, [handle, scale, withText]);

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
    markRange(range);
    // Zooming marks again, but must not pull the user back.
    if (shown.current !== mark) onMarked(range);
    shown.current = mark;
    return () => clearMark(element.ownerDocument);
  }, [mark, textReady, onMarked]);

  // Last, so the drawings above are cancelled before the page is let go.
  useEffect(() => () => handle?.release(), [handle]);

  // React sets these styles through the CSSOM, which the CSP (no inline style) allows.
  return (
    <div
      role="region"
      aria-label={label}
      data-page={index}
      className={`absolute ${outlined ? "outline" : ""} ${rightOfPair ? "-ml-px" : ""} ${dark ? "bg-black outline-white/15" : "bg-white outline-border"}`}
      style={box}
    >
      <canvas ref={canvas} aria-hidden="true" className={`absolute inset-0 size-full ${dark ? "pdf-inverted" : ""}`} />
      {withImages && <canvas ref={images} aria-hidden="true" className="absolute inset-0 size-full" />}
      <PageHighlights page={index} highlights={highlights} flash={props.flash} onFlash={onMarked} />
      <div ref={text} className="pdf-text-layer" data-text-layer={withText || undefined} data-text-ready={textReady || undefined} />
      {links.map(({ area, target }, at) => (
        <button
          key={at}
          type="button"
          aria-label={typeof target === "string" ? target : t.link}
          title={typeof target === "string" ? target : undefined}
          className="absolute cursor-pointer hover:bg-page-hover"
          style={{ left: percent(area.left), top: percent(area.top), width: percent(area.width), height: percent(area.height) }}
          onClick={() => onLink(target)}
          onMouseEnter={(event) => event.buttons === 0 && onLinkHover?.(target, event.currentTarget)}
          onMouseLeave={(event) => onLinkHover?.(null, event.currentTarget)}
        />
      ))}
      <PageNotes page={index} height={box.height} notes={notes} onOpen={onAnnotation} t={t} />
    </div>
  );
}

const percent = (fraction: number) => `${fraction * 100}%`;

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

/** Starts a drawing; the returned function cancels it. A cancelled drawing is not an error. */
function run(task: DrawTask) {
  task.done.catch(() => {});
  return () => task.cancel();
}
