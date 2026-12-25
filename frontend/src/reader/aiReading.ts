import { useCallback, useEffect, useRef } from "react";
import type { AiReading, BookFormat, BookLocator, HighlightPlace, ReaderSelection } from "../contracts";
import type { BookSelection } from "./types";

/** The bottom of a PDF page, as Rust counts it. */
const PDF_PAGE_END = 1000;
/** Quiet time before the selection is sent: dragging changes it many times. */
export const SELECTION_DELAY_MS = 300;
/** Most characters of a selection Rust takes, counted as Rust does: an emoji is one. */
export const MAX_SELECTION_CHARS = 20_000;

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
 * The place is what a highlight of it would keep, as when the user makes one.
 */
export function readerSelection(selection: BookSelection | null, format: BookFormat): ReaderSelection | null {
  const place = selection?.place;
  if (!selection || !place) return null;
  if (format === "pdf") return { ...selectionSpan(place), ...cutText(place.quote), place };
  if (!selection.end) return null;
  return { start: { segment: place.segment, offset: place.offset }, end: selection.end, text: "", truncated: false, place };
}

/** The start of a long text, never half a character: Rust refuses one over the limit. */
function cutText(quote: string): { text: string; truncated: boolean } {
  // As many units as characters, or more: most texts end here.
  if (quote.length <= MAX_SELECTION_CHARS) return { text: quote, truncated: false };
  const characters = Array.from(quote);
  const truncated = characters.length > MAX_SELECTION_CHARS;
  return { text: truncated ? characters.slice(0, MAX_SELECTION_CHARS).join("") : quote, truncated };
}

/** The AI tab of the side panel (SidePanel.tsx). */
const AI_PANEL = "#panel-ai";

const isInAiPanel = (target: EventTarget | null) => target instanceof Element && target.closest(AI_PANEL) !== null;

/**
 * Tells the app, a moment after it settles, what the user selected. Best effort: a failure is quiet.
 *
 * The text of a PDF is in the same page as the terminal, so the browser drops its selection when
 * the user goes there to type. For the AI it still counts, until the user goes somewhere else.
 */
export function useAiSelection(backend: AiReading, bookId: string, format: BookFormat) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const kept = useRef(false);
  const send = useCallback(
    (sent: ReaderSelection | null) => {
      kept.current = false;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        backend.setReaderSelection(bookId, sent).catch(() => {});
      }, SELECTION_DELAY_MS);
    },
    [backend, bookId],
  );
  useEffect(() => {
    const left = ({ target }: Event) => {
      if (kept.current && !isInAiPanel(target)) send(null);
    };
    document.addEventListener("pointerdown", left, true);
    document.addEventListener("focusin", left, true);
    return () => {
      document.removeEventListener("pointerdown", left, true);
      document.removeEventListener("focusin", left, true);
      clearTimeout(timer.current);
    };
  }, [send]);
  return useCallback(
    (selection: BookSelection | null) => {
      if (!selection && format === "pdf" && isInAiPanel(document.activeElement)) kept.current = true;
      else send(readerSelection(selection, format));
    },
    [format, send],
  );
}
