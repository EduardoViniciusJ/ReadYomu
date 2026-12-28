import { type PointerEvent, useEffect, useState } from "react";
import type { PageRect } from "../../contracts";
import type { Point } from "./pieces";

/** Smaller than this part of the page is a click, not an area. */
const SMALLEST = 0.02;

/** Over a page: the user drags a rectangle, given in fractions of what is on screen of it. */
export function AreaPicker({ onPick }: { onPick: (area: PageRect) => void }) {
  const [drag, setDrag] = useState<{ from: Point; to: Point } | null>(null);
  const pointOf = ({ currentTarget, clientX, clientY }: PointerEvent): Point => {
    const { left, top, width, height } = currentTarget.getBoundingClientRect();
    const inside = (value: number) => Math.min(Math.max(value, 0), 1);
    return { x: inside((clientX - left) / width), y: inside((clientY - top) / height) };
  };
  const area = drag && { x: Math.min(drag.from.x, drag.to.x), y: Math.min(drag.from.y, drag.to.y), w: Math.abs(drag.to.x - drag.from.x), h: Math.abs(drag.to.y - drag.from.y) };
  const percent = (fraction: number) => `${fraction * 100}%`;
  return (
    <div
      data-area-picker="true"
      className="absolute inset-0 z-10 cursor-crosshair touch-none"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        // No text gets selected under it.
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        const from = pointOf(event);
        setDrag({ from, to: from });
      }}
      onPointerMove={(event) => drag && setDrag({ ...drag, to: pointOf(event) })}
      onPointerCancel={() => setDrag(null)}
      onPointerUp={() => {
        setDrag(null);
        if (area && area.w >= SMALLEST && area.h >= SMALLEST) onPick(area);
      }}
      onClick={(event) => event.stopPropagation()}
    >
      {area && <div className="absolute border-2 border-primary bg-primary/15" style={{ left: percent(area.x), top: percent(area.y), width: percent(area.w), height: percent(area.h) }} />}
    </div>
  );
}

/** Marking an area to enlarge; Esc gives up. */
export function usePicking() {
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (!picking) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Not to leave the full screen or the book too.
      event.preventDefault();
      event.stopPropagation();
      setPicking(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [picking]);
  return [picking, setPicking] as const;
}
