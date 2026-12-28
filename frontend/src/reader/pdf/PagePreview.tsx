import { useEffect, useRef, useState } from "react";
import type { Messages } from "../../i18n";
import { free } from "./darkImages";
import type { PdfDocument, PdfPageHandle } from "./engine";
import type { PdfPosition } from "./layout";

const WIDTH = 480;
/** Beside the page, or the bar to scroll down would need another one to scroll sideways. */
const SCROLL_BAR = 16;
/** What shows above the place, so its line is not glued to the edge. */
const LEAD = 12;

/** The page a link points to, at the place of the link. The rest of the page is there to scroll. */
export function PagePreview({ doc, place, dark, t }: { doc: PdfDocument; place: PdfPosition; dark: boolean; t: Messages }) {
  const [page, setPage] = useState<PdfPageHandle | null>(null);
  const [drawn, setDrawn] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let gone = false;
    let handle: PdfPageHandle | null = null;
    doc.page(place.page).then(
      (found) => {
        if (gone) return found.release();
        handle = found;
        setPage(found);
      },
      () => {},
    );
    return () => {
      gone = true;
      setPage(null);
      handle?.release();
    };
  }, [doc, place.page]);

  const scale = page ? WIDTH / page.size.width : 0;
  const height = page ? page.size.height * scale : 0;
  useEffect(() => {
    const element = canvas.current;
    if (!page || !element) return;
    if (box.current) box.current.scrollTop = Math.max((height * place.offset) / 1000 - LEAD, 0);
    const task = page.draw(scale, element, null);
    let gone = false;
    task.done.then(
      () => !gone && setDrawn(true),
      () => {},
    );
    return () => {
      gone = true;
      setDrawn(false);
      task.cancel();
      free(element);
    };
  }, [page, scale, height, place.offset]);

  // React sets these sizes through the CSSOM, which the CSP (no inline style) allows.
  return (
    <div ref={box} className={`relative h-72 max-w-full overflow-x-hidden overflow-y-auto ${dark ? "bg-black" : "bg-white"}`} style={{ width: WIDTH + SCROLL_BAR }}>
      {!drawn && <p className={`absolute inset-x-0 p-4 text-center ${dark ? "text-white" : "text-black"}`}>{t.openingPage}</p>}
      <canvas ref={canvas} aria-label={`${t.page} ${place.page + 1}`} role="img" className={`max-w-none ${dark ? "pdf-inverted" : ""}`} style={{ width: WIDTH, height }} />
    </div>
  );
}
