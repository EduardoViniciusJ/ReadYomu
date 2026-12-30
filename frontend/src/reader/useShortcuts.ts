import { useEffect, useRef } from "react";
import { pressed, READER_KEYS, type Shortcut } from "../keys";

export interface Shortcuts {
  left(): void;
  right(): void;
  back(): void;
  forward(): void;
  search(): void;
  goTo(): void;
  bookmark(): void;
  note(): void;
  /** Turns the marker mode on and off. */
  marker(): void;
  /** Turns the balloon with the translation on and off. */
  translate(): void;
  nextHighlight(): void;
  prevBookHighlight(): void;
  nextBookHighlight(): void;
  /** Goes to the other side of the split screen; false when there is only one. */
  switchSide(): boolean;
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
      if (event.defaultPrevented || event.metaKey || event.shiftKey) return;
      const action = actionOf(event, latest.current);
      if (!action) return;
      // Holding a key down only turns pages.
      const held = event.repeat && (event.altKey || !event.key.startsWith("Arrow"));
      if (held || action() !== false) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** The action of the key, from the table in keys.ts. */
function actionOf(event: KeyboardEvent, shortcuts: Shortcuts): (() => boolean | void) | null {
  const names = Object.keys(READER_KEYS) as (keyof typeof READER_KEYS)[];
  const name = names.find((candidate) => {
    const shortcut: Shortcut = READER_KEYS[candidate];
    return event.altKey === Boolean(shortcut.alt) && pressed(shortcut, event);
  });
  if (!name) return null;
  const withArrows = event.key.startsWith("Arrow");
  // Keys with no Ctrl are also typed; F6 would take the focus away from the text.
  const typed = name === "marker" || name === "translate" || name === "switchSide" || name === "prevBookHighlight" || name === "nextBookHighlight";
  return (withArrows && usesArrows(event.target)) || (typed && typing(event.target)) ? null : shortcuts[name];
}

export function typing(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("input, textarea, select, [contenteditable], [role=dialog], [role=alertdialog]") !== null;
}

function usesArrows(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("input, textarea, select, [contenteditable], [role=tablist], [role=dialog]") !== null;
}
