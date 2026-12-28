import { useCallback, useEffect, useMemo, useRef } from "react";
import type { AiReading, BookFormat, BookLocator, HighlightPlace, ReaderSelection } from "../contracts";
import { placeKey } from "./samePlace";
import type { BookSelection } from "./types";

/** The bottom of a PDF page, as Rust counts it. */
const PDF_PAGE_END = 1000;
/** Quiet time before the selection is sent: dragging changes it many times. */
export const SELECTION_DELAY_MS = 300;
/** How long a selection the AI was asked to explain stays: a program may take a while to start. */
export const HOLD_MS = 120_000;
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

function isSame(next: ReaderSelection, old: ReaderSelection | null, format: BookFormat): boolean {
  if (!old || placeKey(next.place) !== placeKey(old.place)) return false;
  // In a PDF the end is a height, which changes a little with the size of the page.
  return format === "pdf" || (next.end.segment === old.end.segment && next.end.offset === old.end.offset);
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
  // The press comes first, then the selection is dropped, and only then the focus moves.
  const inAiPanel = useRef(false);
  const latest = useRef<ReaderSelection | null>(null);
  const held = useRef<{ timer: ReturnType<typeof setTimeout>; dropped: boolean } | null>(null);
  const release = useCallback(() => {
    clearTimeout(held.current?.timer);
    held.current = null;
  }, []);
  const send = useCallback(
    (sent: ReaderSelection | null) => {
      kept.current = false;
      latest.current = sent;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        backend.setReaderSelection(bookId, sent).catch(() => {});
      }, SELECTION_DELAY_MS);
    },
    [backend, bookId],
  );
  useEffect(() => {
    const went = ({ target }: Event) => {
      inAiPanel.current = isInAiPanel(target);
      if (kept.current && !inAiPanel.current) send(null);
    };
    document.addEventListener("pointerdown", went, true);
    document.addEventListener("focusin", went, true);
    return () => {
      document.removeEventListener("pointerdown", went, true);
      document.removeEventListener("focusin", went, true);
      clearTimeout(timer.current);
      release();
    };
  }, [send, release]);
  const tell = useCallback(
    (selection: BookSelection | null) => {
      const next = readerSelection(selection, format);
      if (held.current) {
        const same = next !== null && isSame(next, latest.current, format);
        held.current.dropped = next === null;
        if (same || next === null) return;
        release();
      }
      if (!selection && format === "pdf" && inAiPanel.current) kept.current = true;
      else send(next);
    },
    [format, send, release],
  );
  /**
   * The AI was asked to explain the selection: it goes at once, and stays while the program starts.
   * The panel opening changes the width of the book, and the book may drop its selection for that.
   */
  const hold = useCallback(() => {
    const selected = latest.current;
    if (!selected) return;
    clearTimeout(timer.current);
    backend.setReaderSelection(bookId, selected).catch(() => {});
    const dropped = held.current?.dropped ?? kept.current;
    kept.current = false;
    release();
    const end = () => {
      const gone = held.current?.dropped;
      held.current = null;
      if (gone) tell(null);
    };
    held.current = { timer: setTimeout(end, HOLD_MS), dropped };
  }, [backend, bookId, release, tell]);
  return useMemo(() => Object.assign(tell, { hold }), [tell, hold]);
}

/**
 * Calls `onEntry` when the user goes to the AI panel or types there. The page on screen is saved
 * only after a quiet moment: whoever is about to talk to the AI needs it saved now.
 */
export function useAiPanelEntry(onEntry: () => void) {
  const latest = useRef(onEntry);
  latest.current = onEntry;
  useEffect(() => {
    const entered = ({ target }: Event) => {
      if (isInAiPanel(target)) latest.current();
    };
    const events = ["pointerdown", "focusin", "keydown"];
    for (const event of events) document.addEventListener(event, entered, true);
    return () => {
      for (const event of events) document.removeEventListener(event, entered, true);
    };
  }, []);
}
