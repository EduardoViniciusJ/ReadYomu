import { type RefObject, useCallback, useEffect, useRef } from "react";
import type { BookFormat, CanvasPagePlace, CanvasStore, Highlight } from "../contracts";
import { notePlace } from "../reader/annotations/useAnnotationMenu";
import type { BookLocation, BookViewControls } from "../reader/types";
import type { BoardHandle } from "./Board";
import type { Point } from "./model";

interface Options {
  store: CanvasStore;
  book: { id: string; format: BookFormat };
  controls: RefObject<BookViewControls | null>;
  location: BookLocation | null;
  /** Whether the board is on screen. */
  open: boolean;
  onOpen: () => void;
  onError: (reason: unknown) => void;
}

/** From the book to its board: a passage, or the page on screen. A closed board opens. */
export function usePulls({ store, book, controls, location, open, onOpen, onError }: Options) {
  const board = useRef<BoardHandle | null>(null);
  /** What the board could not take yet: it is still opening, or has not heard of the highlight. */
  const waiting = useRef<((board: BoardHandle) => boolean)[]>([]);
  const deliver = useCallback(() => {
    const { current } = board;
    if (current) waiting.current = waiting.current.filter((put) => !put(current));
  }, []);
  /** The board calls it each time it is drawn. */
  const boardRef = useCallback(
    (handle: BoardHandle | null) => {
      board.current = handle;
      deliver();
    },
    [deliver],
  );
  useEffect(() => {
    if (!open) waiting.current = [];
  }, [open]);
  const put = (action: (board: BoardHandle) => boolean) => {
    waiting.current.push(action);
    deliver();
    if (!open) onOpen();
  };

  const pullPassage = ({ id }: Highlight, at?: Point) => put((to) => to.addCard({ kind: "highlight", id }, at));
  const pullPage = async (at?: Point) => {
    const view = controls.current;
    const here = view?.place();
    if (!view || !here) return;
    // Both now: the reader may turn the page while the photo is drawn.
    const place: CanvasPagePlace = { ...notePlace(book.format, here), ...nameOf(book.format, here.segment, location) };
    const text = view.pageText?.() ?? "";
    const drawing = view.pagePhoto?.();
    try {
      const photo = await drawing;
      const picture = photo ? await store.addCanvasImage(book.id, photo) : null;
      put((to) => to.addPage({ place, text, picture }, at));
    } catch (reason) {
      onError(reason);
    }
  };
  return { board, boardRef, pullPassage, pullPage };
}

/** What the card says until the board opens again: then Rust tells. */
function nameOf(format: BookFormat, segment: number, location: BookLocation | null): Pick<CanvasPagePlace, "chapter" | "page" | "publisherPage"> {
  const chapter = location?.chapter ?? null;
  if (format === "pdf") return { chapter, page: segment + 1 };
  const { current = null, approximate = true } = location?.page ?? {};
  if (current === null) return { chapter, page: null };
  return approximate ? { chapter, page: Number(current) || null } : { chapter, page: null, publisherPage: current };
}
