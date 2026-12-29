// The same guard as commands/Modal.tsx, for a window that decides itself what Esc does.
import { type RefObject, useEffect, useRef } from "react";

export function useKeysInside(dialog: RefObject<HTMLDialogElement | null>, onEscape: () => void) {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    // When the button with the focus goes away, the browser sends the keys to the page.
    const outside = (event: KeyboardEvent) => {
      if (event.target instanceof Node && dialog.current?.contains(event.target)) return;
      event.stopPropagation();
      if (event.key !== "Escape") return;
      event.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", outside, { capture: true });
    return () => window.removeEventListener("keydown", outside, { capture: true });
  }, [dialog]);
  // After each change: the focus that fell out comes back in.
  useEffect(() => {
    const element = dialog.current;
    if (!element || element.contains(document.activeElement)) return;
    element.querySelector<HTMLElement>("input, textarea, select")?.focus({ preventScroll: true });
  });
}
