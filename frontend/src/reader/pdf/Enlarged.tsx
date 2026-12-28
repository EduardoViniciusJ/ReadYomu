import { MinusIcon, PlusIcon, XIcon } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import type { PageRect, PageTurn } from "../../contracts";
import type { Messages } from "../../i18n";
import type { PdfDocument, PdfPageHandle } from "./engine";
import { free } from "./darkImages";
import { isSideways, type Point } from "./pieces";

/** Part of a page to be seen large. */
export interface EnlargedArea {
  page: number;
  turn: PageTurn;
  area: PageRect;
  /** An image keeps its colors in a dark page. */
  isFigure: boolean;
}

interface EnlargedProps extends EnlargedArea {
  doc: PdfDocument;
  /** The colors inverted. */
  inverted: boolean;
  onClose: () => void;
  t: Messages;
}

const STEP = 1.25;
const MOST = 8;
/** Blank around it at first, and the bar above. */
const [AIR, BAR] = [48, 56];
/** Never drawn with more pixels than this: past it, it is only stretched. */
const MOST_PIXELS = 16_000_000;
/** Drawn again this long after the zoom stops. */
const REDRAW = 150;

/** A figure, a table or any part of a page over everything else, with zoom and dragging. */
export function Enlarged({ doc, page, turn, area, inverted, onClose, t }: EnlargedProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const handle = useHandle(doc, page);
  const [zoom, setZoom] = useState(1);
  /** What stays under the pointer while the zoom changes: a point of the area and one of the window. */
  const held = useRef<{ at: Point; under: Point } | null>(null);
  const drag = useRef<Point | null>(null);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  const flat = { width: (handle?.size.width ?? 0) * area.w, height: (handle?.size.height ?? 0) * area.h };
  const shown = isSideways(turn) ? { width: flat.height, height: flat.width } : flat;
  const fit = handle ? Math.min((window.innerWidth - AIR) / shown.width, (window.innerHeight - BAR - AIR) / shown.height) : 1;
  const scale = fit * zoom;

  const zoomBy = useCallback((factor: number, pointer?: Point) => {
    const element = view.current;
    if (!element) return;
    const box = element.getBoundingClientRect();
    const under = pointer ? { x: pointer.x - box.left, y: pointer.y - box.top } : { x: element.clientWidth / 2, y: element.clientHeight / 2 };
    held.current = { under, at: { x: (element.scrollLeft + under.x) / element.scrollWidth, y: (element.scrollTop + under.y) / element.scrollHeight } };
    setZoom((current) => Math.min(Math.max(current * factor, 1), MOST));
  }, []);

  useLayoutEffect(() => {
    const element = view.current;
    if (!element || !held.current) return;
    const { at, under } = held.current;
    element.scrollLeft = at.x * element.scrollWidth - under.x;
    element.scrollTop = at.y * element.scrollHeight - under.y;
    held.current = null;
  }, [zoom]);

  // React listens to the wheel without being able to stop the scroll.
  useEffect(() => {
    const element = view.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.deltaY !== 0) zoomBy(event.deltaY < 0 ? STEP : 1 / STEP, { x: event.clientX, y: event.clientY });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [zoomBy]);

  const onKeyDown = (event: KeyboardEvent) => {
    // The keys here are not the reader's.
    event.stopPropagation();
    if (event.key === "+" || event.key === "=") zoomBy(STEP);
    else if (event.key === "-") zoomBy(1 / STEP);
    else if (event.key === "0") setZoom(1);
    else return;
    event.preventDefault();
  };
  const onPointerMove = ({ clientX, clientY }: PointerEvent) => {
    const element = view.current;
    if (!drag.current || !element) return;
    element.scrollLeft -= clientX - drag.current.x;
    element.scrollTop -= clientY - drag.current.y;
    drag.current = { x: clientX, y: clientY };
  };

  return (
    <Dialog ref={dialog} aria-label={t.enlarged} className="flex-col p-0 backdrop:bg-black/85 open:flex" onClose={onClose} onKeyDown={onKeyDown}>
      <div className="flex h-14 w-full shrink-0 items-center gap-2 border-b border-border bg-background px-3 text-foreground">
        <Button size="icon" aria-label={t.zoomOut} title={t.zoomOut} disabled={zoom <= 1} onClick={() => zoomBy(1 / STEP)}>
          <MinusIcon />
        </Button>
        <span className="min-w-14 text-center text-sm tabular-nums">{Math.round(zoom * 100)}%</span>
        <Button size="icon" aria-label={t.zoomIn} title={t.zoomIn} disabled={zoom >= MOST} onClick={() => zoomBy(STEP)}>
          <PlusIcon />
        </Button>
        <Button variant="ghost" size="icon" className="ml-auto" aria-label={t.close} title={t.close} onClick={() => dialog.current?.close()}>
          <XIcon />
        </Button>
      </div>
      <div
        ref={view}
        className="flex min-h-0 w-full flex-1 cursor-grab touch-none overflow-auto active:cursor-grabbing"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture?.(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        {handle && (
          <div className="relative m-auto shrink-0" style={{ width: shown.width * scale, height: shown.height * scale }}>
            <Drawing handle={handle} area={area} scale={scale} turn={turn} width={flat.width * scale} height={flat.height * scale} inverted={inverted} />
          </div>
        )}
      </div>
    </Dialog>
  );
}

interface DrawingProps {
  handle: PdfPageHandle;
  area: PageRect;
  scale: number;
  turn: PageTurn;
  width: number;
  height: number;
  inverted: boolean;
}

/** Stretched while the zoom changes, and drawn again when it stops. */
function Drawing({ handle, area, scale, turn, width, height, inverted }: DrawingProps) {
  const holder = useRef<HTMLDivElement>(null);
  const ratio = window.devicePixelRatio || 1;
  const sharp = Math.min(scale, scale * Math.sqrt(MOST_PIXELS / (width * height * ratio * ratio)));
  const isFirst = useRef(true);
  useEffect(() => {
    let cancel = () => {};
    const timer = setTimeout(
      () => {
        isFirst.current = false;
        const canvas = document.createElement("canvas");
        canvas.className = "size-full";
        const task = handle.draw(sharp, canvas, null, false, area);
        cancel = task.cancel;
        // The old drawing stays until the new one is ready.
        task.done.then(
          () => {
            const old = holder.current?.querySelector("canvas");
            holder.current?.replaceChildren(canvas);
            if (old) free(old);
          },
          () => {},
        );
      },
      isFirst.current ? 0 : REDRAW,
    );
    return () => {
      clearTimeout(timer);
      cancel();
    };
  }, [handle, area, sharp]);
  return (
    <div
      ref={holder}
      role="img"
      className={`absolute top-1/2 left-1/2 ${inverted ? "pdf-inverted" : "bg-white"}`}
      style={{ width, height, transform: `translate(-50%, -50%) rotate(${turn}deg)` }}
    />
  );
}

function useHandle(doc: PdfDocument, page: number): PdfPageHandle | null {
  const [handle, setHandle] = useState<PdfPageHandle | null>(null);
  useEffect(() => {
    let gone = false;
    let release = () => {};
    doc.page(page).then(
      (found) => {
        if (gone) return found.release();
        release = found.release;
        setHandle(found);
      },
      () => {},
    );
    return () => {
      gone = true;
      release();
    };
  }, [doc, page]);
  return handle;
}
