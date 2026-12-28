import { useVirtualizer } from "@tanstack/react-virtual";
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";

interface VirtualRowsProps {
  /** What scrolls. Its only child holds the rows and whatever comes above them. */
  scroller: RefObject<HTMLElement | null>;
  label: string;
  count: number;
  rowHeight: number;
  children: (row: number) => ReactNode;
}

/** Draws only the rows on screen, so a thousand books cost the same as ten. */
export function VirtualRows({ scroller, label, count, rowHeight, children }: VirtualRowsProps) {
  const list = useRef<HTMLDivElement>(null);
  const top = useTopIn(scroller, list);
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    overscan: 3,
    scrollMargin: top,
  });
  // Row heights are cached: throw them away when the cover size or the layout changes.
  useLayoutEffect(() => virtualizer.measure(), [virtualizer, rowHeight]);

  // React sets these styles through the DOM, which the CSP (no inline style) allows.
  return (
    <div ref={list} role="list" aria-label={label} className="relative" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((row) => (
        <div
          key={row.key}
          role="presentation"
          className="absolute inset-x-0 top-0"
          style={{ transform: `translateY(${row.start - top}px)` }}
        >
          {children(row.index)}
        </div>
      ))}
    </div>
  );
}

/** Where an element is from the top of what scrolls, whatever the scroll is now. */
export function topIn(scroller: HTMLElement, element: HTMLElement): number {
  return Math.round(element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop);
}

/** The same, kept up to date while what is above changes size. */
function useTopIn(scroller: RefObject<HTMLElement | null>, element: RefObject<HTMLElement | null>): number {
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    const box = scroller.current;
    const content = box?.firstElementChild;
    if (!box || !content) return;
    const measure = () => element.current && setTop(topIn(box, element.current));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [scroller, element]);
  return top;
}
