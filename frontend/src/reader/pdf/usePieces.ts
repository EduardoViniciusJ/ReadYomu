import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PageRect, PdfPageView } from "../../contracts";
import { free } from "./darkImages";
import type { PdfDocument } from "./engine";
import type { PageSize } from "./layout";
import { contentOf, inkOf, samplePages } from "./margins";
import { type Piece, piecesOf } from "./pieces";

/** Wide enough for the lines of the text, and quick to look through. */
const SAMPLE_WIDTH = 200;

/** The pieces on screen. With the margins cut, it also measures them, once per book. */
export function usePieces(doc: PdfDocument | null, sizes: PageSize[], view: PdfPageView, onView: (next: PdfPageView) => void) {
  const latest = useRef({ view, onView });
  latest.current = { view, onView };
  const [inks, setInks] = useState<ReadonlyMap<number, PageRect>>(new Map());
  const [noMargins, setNoMargins] = useState(false);
  const { cropMargins, content } = view;
  const isWanted = cropMargins && content === null;

  useEffect(() => {
    setNoMargins(false);
    if (!doc || !isWanted) return;
    let gone = false;
    void measure(doc, () => gone).then((found) => {
      if (gone) return;
      if (found) latest.current.onView({ ...latest.current.view, content: found });
      else setNoMargins(true);
    });
    return () => {
      gone = true;
    };
  }, [doc, isWanted]);

  /** A page with something out of the common area shows it too. */
  const onDrawn = useCallback(
    (page: number, canvas: HTMLCanvasElement) => {
      if (!cropMargins || !content) return;
      const ink = inkOfCanvas(canvas);
      const common = page % 2 === 0 ? content.odd : content.even;
      if (!ink || isInside(ink, common)) return;
      setInks((current) => (current.has(page) ? current : new Map(current).set(page, ink)));
    },
    [cropMargins, content],
  );
  const pieces = useMemo((): Piece[] => piecesOf(sizes, view, inks), [sizes, view, inks]);
  return { pieces, onDrawn, noMargins };
}

/** The blank `inkOf` leaves around the ink may be cut: pages almost alike keep the same size. */
const AIR = 0.007;

function isInside(ink: PageRect, area: PageRect): boolean {
  return ink.x >= area.x - AIR && ink.y >= area.y - AIR && ink.x + ink.w <= area.x + area.w + AIR && ink.y + ink.h <= area.y + area.h + AIR;
}

/** One page after the other, so the ones on screen are not kept waiting. */
async function measure(doc: PdfDocument, isGone: () => boolean): Promise<PdfPageView["content"]> {
  const inks: { page: number; ink: PageRect | null }[] = [];
  for (const page of samplePages(doc.pageCount)) {
    if (isGone()) return null;
    // A page that cannot be drawn says nothing about the margins.
    inks.push({ page, ink: await inkOfPage(doc, page).catch(() => null) });
  }
  return contentOf(inks);
}

async function inkOfPage(doc: PdfDocument, page: number): Promise<PageRect | null> {
  const handle = await doc.page(page);
  const canvas = document.createElement("canvas");
  try {
    await handle.draw(SAMPLE_WIDTH / handle.size.width, canvas, null).done;
    return inkOfCanvas(canvas);
  } finally {
    free(canvas);
    handle.release();
  }
}

function inkOfCanvas(canvas: HTMLCanvasElement): PageRect | null {
  if (canvas.width === 0 || canvas.height === 0) return null;
  const small = document.createElement("canvas");
  small.width = Math.min(SAMPLE_WIDTH, canvas.width);
  small.height = Math.max(Math.round((canvas.height * small.width) / canvas.width), 1);
  const context = small.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = "high";
  context.drawImage(canvas, 0, 0, small.width, small.height);
  const ink = inkOf(context.getImageData(0, 0, small.width, small.height));
  free(small);
  return ink;
}
