import { useEffect, useMemo, useRef } from "react";
import type { Backend, BookLocator } from "../../contracts";
import { inOrder } from "../position";
import type { BookSide } from "./useBookSide";

interface Options {
  backend: Backend;
  bookId: string;
  open: boolean;
  active: BookSide;
  first: BookSide;
  /** Saves the place of the first side, if it was still waiting. */
  flushFirst: () => Promise<unknown>;
}

/**
 * Tells the AI tools what the active side shows. Saving the place of the first side tells
 * them that side, so it is saved before, and never after: what was waiting in it also reaches
 * the disk as soon as the user goes to the other side.
 */
export function useShownSide({ backend, bookId, open, active, first, flushFirst }: Options) {
  const show = useMemo(
    () => inOrder(({ start, end }: { start: BookLocator; end: BookLocator }) => backend.showSide(bookId, start, end)),
    [backend, bookId],
  );
  const wasSplit = useRef(false);
  const turn = useRef(0);
  const visible = active.location?.visible;
  // By itself, the first side tells its place when it saves it.
  const readingPlace = active.id === "second" ? first.location : null;
  const place = active.id === "second" ? visible : null;
  const latest = useRef(visible);
  latest.current = visible;
  useEffect(() => {
    if (!open && !wasSplit.current) return;
    wasSplit.current = open;
    const mine = ++turn.current;
    const tell = async () => {
      await flushFirst().catch(() => {});
      if (mine === turn.current && latest.current) await show(latest.current);
    };
    // Best effort, as the selection: a failure is quiet.
    tell().catch(() => {});
  }, [open, active.id, place, readingPlace, show, flushFirst]);
}
