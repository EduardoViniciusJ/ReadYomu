import type { PointerEvent as ReactPointerEvent } from "react";
import type { Point } from "./model";

// Dragging to the board what is outside it: an entry of the notes panel, a passage, the page. It follows the pointer by hand: the
// window receives files dropped by the system, and on Windows that turns HTML drag off.

const THRESHOLD = 6;

/** While something is dragged, the book ignores the mouse: its frame would swallow the events. */
export function holdBook(): () => void {
  document.documentElement.dataset.dragging = "true";
  return () => delete document.documentElement.dataset.dragging;
}

/** Calls `onDrop` if the pointer is let go over the board. Escape gives up. */
export function dragCard<T>(event: ReactPointerEvent<HTMLElement>, source: T, text: string, onDrop: (source: T, at: Point) => void) {
  if (event.button !== 0 || event.pointerType === "touch") return;
  const start = { x: event.clientX, y: event.clientY };
  let ghost: HTMLElement | null = null;
  let release = () => {};

  const move = ({ clientX, clientY }: PointerEvent) => {
    if (!ghost) {
      if (Math.hypot(clientX - start.x, clientY - start.y) < THRESHOLD) return;
      ghost = document.createElement("div");
      ghost.className = "card-ghost";
      ghost.setAttribute("aria-hidden", "true");
      ghost.textContent = text;
      document.body.append(ghost);
      release = holdBook();
      // The press may have started to select the text around the entry.
      document.getSelection()?.removeAllRanges();
    }
    ghost.style.translate = `${clientX + 12}px ${clientY + 12}px`;
  };
  const up = ({ clientX, clientY }: PointerEvent) => {
    const dragged = ghost !== null;
    end();
    if (!dragged) return;
    // Let go over the entry itself, the browser would also click it.
    window.addEventListener("click", stopClick, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", stopClick, { capture: true }));
    if (document.elementFromPoint(clientX, clientY)?.closest("[data-canvas-board]")) onDrop(source, { x: clientX, y: clientY });
  };
  const key = (pressed: KeyboardEvent) => {
    if (pressed.key !== "Escape" || !ghost) return;
    pressed.preventDefault();
    pressed.stopPropagation();
    end();
  };
  const end = () => {
    ghost?.remove();
    release();
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", end);
    window.removeEventListener("keydown", key, { capture: true });
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", end);
  window.addEventListener("keydown", key, { capture: true });
}

function stopClick(event: MouseEvent) {
  event.preventDefault();
  event.stopPropagation();
}
