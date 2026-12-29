import { type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { boardWidth, MIN_BOOK } from "../../canvas/boardWidth";
import type { Backend, BookSummary } from "../../contracts";
import type { BookViewControls } from "../types";
import { sideBackend } from "./sideBackend";
import { type BookSide, type SideId, useBookSide } from "./useBookSide";
import { useShownSide } from "./useShownSide";

interface Options {
  backend: Backend;
  book: BookSummary;
  /** The width both sides share. */
  space: number;
  /** Always those of the side in use. */
  controls: RefObject<BookViewControls | null>;
  onMoved: (id: SideId) => void;
  /** The view of a side is ready, with its controls. */
  onOpened: (id: SideId, controls: BookViewControls) => void;
  /** The other side is in use now: what was open over the book is not about it. */
  onSwitch: () => void;
  /** The view of a side failed. */
  onFailed: () => void;
}

/** The same book in two sides. The keys, the contents and the search go to the active one. */
export function useSplit({ backend, book, space, controls, onMoved, onOpened, onSwitch, onFailed }: Options) {
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<SideId>("first");
  const [wanted, setWanted] = useState<number | null>(null);
  /** The same, at once: an event may come before the next drawing. */
  const now = useRef<{ open: boolean; active: SideId }>({ open: false, active: "first" });
  const sides = useRef<Record<SideId, BookSide> | null>(null);
  const latest = useRef({ onOpened, onSwitch });
  latest.current = { onOpened, onSwitch };

  /** Hands over the controls of the active side. Closing the search takes the marks of both. */
  const handOver = useCallback(() => {
    const active = sides.current?.[now.current.active].controls.current ?? null;
    const clearMark = () => Object.values(sides.current ?? {}).forEach((side) => side.controls.current?.clearMark());
    controls.current = active && { ...active, clearMark };
  }, [controls]);
  const opened = (id: SideId) => {
    if (id === now.current.active) handOver();
    const view = sides.current?.[id].controls.current;
    if (view) latest.current.onOpened(id, view);
  };
  const flushFirst = useCallback(() => Promise.resolve(sides.current?.first.controls.current?.savePosition()), []);
  const second = useMemo(() => sideBackend(backend, flushFirst), [backend, flushFirst]);
  sides.current = {
    first: useBookSide({ id: "first", backend, onMoved, onOpened: opened, onFailed }),
    second: useBookSide({ id: "second", backend: second, onMoved, onOpened: opened, onFailed }),
  };

  /** `selecting`: by a selection made in it, which has to stay. */
  const activate = useCallback(
    (id: SideId, selecting = false) => {
      const { open, active } = now.current;
      if (active === id || (id === "second" && !open)) return;
      now.current.active = id;
      // The text of a PDF is in the page of the app, which has one selection for both sides.
      if (!selecting || book.format !== "pdf") sides.current?.[active].controls.current?.clearSelection();
      handOver();
      setActiveId(id);
      latest.current.onSwitch();
    },
    [book.format, handOver],
  );
  /** Only once drawn: until then, in a narrow window, the side to go to is still inert. */
  const wantsFocus = useRef(false);
  useLayoutEffect(() => {
    if (!wantsFocus.current) return;
    wantsFocus.current = false;
    controls.current?.focus();
  }, [open, activeId, controls]);
  const show = useCallback(() => {
    if (now.current.open) return;
    now.current.open = true;
    // What failed late in the one that closed is not about this one.
    sides.current?.second.forget();
    setOpen(true);
    activate("second");
  }, [activate]);
  /** The first side stays where it is. */
  const close = useCallback(() => {
    if (!now.current.open) return;
    activate("first");
    now.current.open = false;
    setOpen(false);
    sides.current?.second.forget();
    wantsFocus.current = true;
  }, [activate]);
  const toggle = useCallback(() => {
    activate(now.current.active === "first" ? "second" : "first");
    wantsFocus.current = true;
  }, [activate]);

  const { first } = sides.current;
  const active = sides.current[activeId];
  const shown = open ? [first, sides.current.second] : [first];
  useShownSide({ backend, bookId: book.id, open, active, first, flushFirst });
  return {
    open,
    /** There is room for one side at a time. */
    narrow: open && space < 2 * MIN_BOOK,
    sides: shown,
    error: shown.find((side) => side.error)?.error ?? null,
    picking: shown.some((side) => side.picking),
    first,
    active,
    /** The active side, also in the middle of an event. */
    activeNow: useCallback(() => now.current.active, []),
    width: boardWidth(wanted, space, MIN_BOOK),
    space,
    setWidth: setWanted,
    activate,
    show,
    close,
    toggle,
  };
}

export type Split = ReturnType<typeof useSplit>;
