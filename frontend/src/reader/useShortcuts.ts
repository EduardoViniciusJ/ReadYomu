import { useEffect, useRef } from "react";

export interface Shortcuts {
  left(): void;
  right(): void;
  search(): void;
  goTo(): void;
  bookmark(): void;
  note(): void;
  nextHighlight(): void;
  fullScreen(): void;
  /** Closes one thing; false when there is nothing to close. */
  escape(): boolean;
}

/**
 * The reader's keys. The ones typed in the book's frame come here too (protect.ts).
 * Whoever handles a key first, such as an open popover, calls `preventDefault`.
 */
export function useShortcuts(shortcuts: Shortcuts) {
  const latest = useRef(shortcuts);
  latest.current = shortcuts;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.shiftKey) return;
      const action = event.ctrlKey ? withCtrl(event.key, latest.current) : plain(event, latest.current);
      if (!action) return;
      // Holding a key down only turns pages.
      const held = event.repeat && !event.key.startsWith("Arrow");
      if (held || action() !== false) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

type Action = (() => boolean | void) | null;

function withCtrl(key: string, shortcuts: Shortcuts): Action {
  switch (key.toLowerCase()) {
    case "f":
      return shortcuts.search;
    case "g":
      return shortcuts.goTo;
    case "d":
      return shortcuts.bookmark;
    case "m":
      return shortcuts.note;
    case "h":
      return shortcuts.nextHighlight;
    default:
      return null;
  }
}

function plain(event: KeyboardEvent, shortcuts: Shortcuts): Action {
  switch (event.key) {
    case "ArrowLeft":
      return usesArrows(event.target) ? null : shortcuts.left;
    case "ArrowRight":
      return usesArrows(event.target) ? null : shortcuts.right;
    case "F11":
      return shortcuts.fullScreen;
    case "Escape":
      return shortcuts.escape;
    default:
      return null;
  }
}

function usesArrows(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("input, textarea, select, [contenteditable], [role=tablist], [role=dialog]") !== null;
}
