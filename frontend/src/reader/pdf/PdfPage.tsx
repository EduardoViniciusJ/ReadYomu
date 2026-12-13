import { useEffect, useRef, useState } from "react";
import type { DrawTask, PdfDocument, PdfPageHandle } from "./engine";
import type { PageSize } from "./layout";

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
  onSize: (index: number, size: PageSize) => void;
}

/** One page on screen. Leaving the screen unmounts it, which frees its canvas. */
export function PdfPage({ doc, index, top, width, height, scale, withText, label, onSize }: PdfPageProps) {
  const handle = usePageHandle(doc, index, onSize);
  const canvas = useRef<HTMLCanvasElement>(null);
  const text = useRef<HTMLDivElement>(null);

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
    const stop = run(handle.draw(scale, null, element));
    return () => {
      stop();
      element.replaceChildren();
    };
  }, [handle, scale, withText]);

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
    </div>
  );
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
