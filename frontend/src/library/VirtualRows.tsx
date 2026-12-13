import { useVirtualizer } from "@tanstack/react-virtual";
import { type ReactNode, type RefObject, useLayoutEffect } from "react";

interface VirtualRowsProps {
  scroller: RefObject<HTMLElement | null>;
  label: string;
  count: number;
  rowHeight: number;
  children: (row: number) => ReactNode;
}

/** Draws only the rows on screen, so a thousand books cost the same as ten. */
export function VirtualRows({ scroller, label, count, rowHeight, children }: VirtualRowsProps) {
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    overscan: 3,
  });
  // Row heights are cached: throw them away when the cover size or the layout changes.
  useLayoutEffect(() => virtualizer.measure(), [virtualizer, rowHeight]);

  // React sets these styles through the DOM, which the CSP (no inline style) allows.
  return (
    <div role="list" aria-label={label} className="relative" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((row) => (
        <div
          key={row.key}
          role="presentation"
          className="absolute inset-x-0 top-0"
          style={{ transform: `translateY(${row.start}px)` }}
        >
          {children(row.index)}
        </div>
      ))}
    </div>
  );
}
