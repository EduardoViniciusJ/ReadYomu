import { useEffect, useRef, useState } from "react";
import type { DrawTask, PdfDocument, PdfLink, PdfPageHandle } from "./engine";
import { clearMark, markRange, rangeOfOccurrence } from "../textMatch";
import type { PageSize } from "./layout";

/** A text to mark in a page: its `occurrence`-th place, from 0. */
export interface PdfMark {
  match: string;
  occurrence: number;
}

interface PdfPageProps {
  doc: PdfDocument;
  index: number;
  top: number;
  width: number;
  height: number;
  scale: number;
  /** Only the pages on screen get a text layer. */
  withText: boolean;
  label: string;
  mark: PdfMark | null;
  /** The mark is on screen for the first time. */
  onMarked: (range: Range) => void;
  onLink: (target: PdfLink["target"]) => void;
  linkLabel: string;
  onSize: (index: number, size: PageSize) => void;
}

/** One page on screen. Leaving the screen unmounts it, which frees its canvas. */
export function PdfPage(props: PdfPageProps) {
  const { doc, index, top, width, height, scale, withText, label, mark, onMarked, onLink, linkLabel, onSize } = props;
  const handle = usePageHandle(doc, index, onSize);
  const links = useLinks(handle, withText);
  const canvas = useRef<HTMLCanvasElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const [textReady, setTextReady] = useState(false);
  const shown = useRef<PdfMark | null>(null);

  useEffect(() => {
    const element = canvas.current;
    if (!handle || !element) return;
    const stop = run(handle.draw(scale, element, null));
    return () => {
      stop();
      // A canvas holds its pixels until resized; zero it so the memory goes now.
      element.width = 0;
      element.height = 0;
    };
  }, [handle, scale]);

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
      className="absolute left-1/2 -translate-x-1/2 bg-white shadow-md"
      style={{ top, width, height }}
    >
      <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 size-full" />
      <div ref={text} className="pdf-text-layer" data-text-layer={withText || undefined} />
      {links.map(({ area, target }, at) => (
        <button
          key={at}
          type="button"
          aria-label={typeof target === "string" ? target : linkLabel}
          title={typeof target === "string" ? target : undefined}
          className="absolute cursor-pointer hover:bg-info/15"
          style={{ left: percent(area.left), top: percent(area.top), width: percent(area.width), height: percent(area.height) }}
          onClick={() => onLink(target)}
        />
      ))}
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
