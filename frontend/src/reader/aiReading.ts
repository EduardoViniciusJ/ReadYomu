import { useCallback, useEffect, useRef, useState } from "react";
import type { AiReading, BookFormat, BookLocator, BookSummary, HighlightPlace, ReaderSelection } from "../contracts";
import type { BookSelection } from "./types";

/** The bottom of a PDF page, as Rust counts it. */
const PDF_PAGE_END = 1000;
/** Quiet time before the selection is sent: dragging changes it many times. */
export const SELECTION_DELAY_MS = 300;

/** Where a PDF selection starts and ends, in Rust's places: the bottom of its last rectangle. */
export function selectionSpan(place: HighlightPlace): { start: BookLocator; end: BookLocator } {
  const start = { segment: place.segment, offset: place.offset };
  const { anchor } = place;
  if (!("parts" in anchor)) return { start, end: start };
  const last = anchor.parts.at(-1);
  if (!last) return { start, end: start };
  const bottom = Math.max(...last.rects.map((rect) => rect.y + rect.h), 0);
  const offset = last.rects.length ? Math.min(PDF_PAGE_END, Math.ceil(bottom * PDF_PAGE_END)) : PDF_PAGE_END;
  return { start, end: { segment: last.page, offset } };
}

/**
 * What the AI tools get of a selection on screen; null when there is none or its place is not known.
 * An EPUB or TXT sends no text: Rust reads it from the book. Only a PDF sends what the window saw.
 */
export function readerSelection(selection: BookSelection | null, format: BookFormat): ReaderSelection | null {
  const place = selection?.place;
  if (!selection || !place) return null;
  if (format === "pdf") return { ...selectionSpan(place), text: place.quote };
  if (!selection.end) return null;
  return { start: { segment: place.segment, offset: place.offset }, end: selection.end, text: "" };
}

/** Tells the app, a moment after it settles, what the user selected. Best effort: a failure is quiet. */
export function useAiSelection(backend: AiReading, bookId: string, format: BookFormat) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return useCallback(
    (selection: BookSelection | null) => {
      clearTimeout(timer.current);
      const sent = readerSelection(selection, format);
      timer.current = setTimeout(() => {
        backend.setReaderSelection(bookId, sent).catch(() => {});
      }, SELECTION_DELAY_MS);
    },
    [backend, bookId, format],
  );
}

/** The no-spoiler mode of the book: off unless the user turned it on. */
export function useNoSpoiler(backend: AiReading, book: BookSummary, failed: (reason: unknown) => void) {
  const [on, setOn] = useState(book.noSpoiler ?? false);
  const toggle = useCallback(() => {
    const next = !on;
    backend.setNoSpoiler(book.id, next).then(() => setOn(next), failed);
  }, [backend, book.id, on, failed]);
  return { on, toggle };
}
