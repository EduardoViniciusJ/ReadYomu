import { type KeyboardEvent, type PointerEvent, useRef } from "react";
import type { Messages } from "../i18n";
import {
  DEFAULT_PANEL_WIDTH,
  MIN_PANEL_WIDTH,
  clampPanelWidth,
  maxPanelWidth,
  widthAfterKey,
} from "./panelWidth";

interface PanelEdgeProps {
  /** The width on screen now. */
  width: number;
  windowWidth: number;
  /** While dragging or pressing keys: only the screen changes. */
  onChange: (width: number) => void;
  /** When the mouse is released or the key is let go: time to save. */
  onCommit: (width: number) => void;
  t: Messages;
}

/** The left edge of the side panel: drag it, or use the arrow keys, Home and End. A double click goes back to the default. */
export function PanelEdge({ width, windowWidth, onChange, onCommit, t }: PanelEdgeProps) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const current = useRef(width);
  current.current = width;

  const move = (next: number) => {
    current.current = next;
    onChange(next);
  };
  const pointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { x: event.clientX, width };
  };
  const pointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    // The panel grows as the mouse goes left.
    move(clampPanelWidth(drag.current.width + drag.current.x - event.clientX, windowWidth));
  };
  const release = () => {
    if (!drag.current) return;
    drag.current = null;
    onCommit(current.current);
  };
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = widthAfterKey(event.key, current.current, windowWidth);
    if (next === null) return;
    event.preventDefault();
    move(next);
  };
  const keyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (widthAfterKey(event.key, current.current, windowWidth) !== null) onCommit(current.current);
  };
  const reset = () => {
    const next = clampPanelWidth(DEFAULT_PANEL_WIDTH, windowWidth);
    move(next);
    onCommit(next);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t.resizeSidePanel}
      aria-controls="reader-panel"
      aria-valuenow={width}
      aria-valuemin={MIN_PANEL_WIDTH}
      aria-valuemax={maxPanelWidth(windowWidth)}
      tabIndex={0}
      className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none transition-colors hover:bg-primary/40 focus-visible:bg-primary/40 focus-visible:outline-none"
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={release}
      onPointerCancel={release}
      onKeyDown={keyDown}
      onKeyUp={keyUp}
      onDoubleClick={reset}
    />
  );
}
