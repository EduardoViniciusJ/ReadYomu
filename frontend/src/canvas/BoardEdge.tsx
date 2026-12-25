import { type PointerEvent, useRef } from "react";
import type { Messages } from "../i18n";
import { boardWidth, boardWidthAfterKey, MIN_BOARD, MIN_BOOK } from "./boardWidth";

interface BoardEdgeProps {
  width: number;
  /** What the book and the board share. */
  space: number;
  /** `null` goes back to half. */
  onWidth: (width: number | null) => void;
  t: Messages;
}

/** Between the book and the board: drag it, or use the arrow keys, Home and End. A double click goes back to half. */
export function BoardEdge({ width, space, onWidth, t }: BoardEdgeProps) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const stop = () => {
    drag.current = null;
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t.resizeCanvas}
      aria-valuenow={width}
      aria-valuemin={MIN_BOARD}
      aria-valuemax={Math.max(MIN_BOARD, space - MIN_BOOK)}
      tabIndex={0}
      className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none transition-colors hover:bg-primary/40 focus-visible:bg-primary/40 focus-visible:outline-none"
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        drag.current = { x: event.clientX, width };
      }}
      onPointerMove={(event) => drag.current && onWidth(boardWidth(drag.current.width + drag.current.x - event.clientX, space))}
      onPointerUp={stop}
      onPointerCancel={stop}
      onKeyDown={(event) => {
        const next = boardWidthAfterKey(event.key, width, space);
        if (next === null) return;
        event.preventDefault();
        onWidth(next);
      }}
      onDoubleClick={() => onWidth(null)}
    />
  );
}
