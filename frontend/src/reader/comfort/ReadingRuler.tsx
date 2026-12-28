import { type ReactNode, useCallback, useRef } from "react";
import type { ComfortSettings } from "../../contracts";
import { bookLength } from "../bookScale";
import { useUiScale } from "../uiScale";

interface ReadingRulerProps {
  ruler: ComfortSettings["ruler"];
  /** Gets the way to tell the pointer from inside a frame. */
  children: (onPointer: (clientY: number) => void) => ReactNode;
}

/**
 * The area of the book, with a clear band that follows the pointer and the rest
 * darker. The frame is there with the ruler off too, so the book is not reopened.
 */
export function ReadingRuler({ ruler, children }: ReadingRulerProps) {
  const height = bookLength(ruler.height, useUiScale());
  const area = useRef<HTMLDivElement>(null);
  const band = useRef<HTMLDivElement>(null);
  // Straight to the element: the pointer moves far too often to redraw the reader.
  const move = useCallback((clientY: number) => {
    const top = area.current?.getBoundingClientRect().top ?? 0;
    if (band.current) band.current.style.top = `${clientY - top}px`;
  }, []);
  return (
    <div ref={area} className="relative flex min-h-0 flex-1 flex-col overflow-hidden" onPointerMove={(event) => move(event.clientY)}>
      {children(move)}
      {ruler.enabled && (
        <div
          ref={band}
          aria-hidden="true"
          data-testid="reading-ruler"
          className="pointer-events-none absolute inset-x-0 z-10 -translate-y-1/2 shadow-[0_0_0_100vmax_rgb(0_0_0/0.5)]"
          style={{ top: "40%", height }}
        />
      )}
    </div>
  );
}
