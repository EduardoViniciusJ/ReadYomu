import { type MouseEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { Highlight } from "../../contracts";
import { readable, textRects } from "../annotations/quote";
import type { BookSelection, BookViewProps, ShownAnnotation } from "../types";
import { MAX_PAGES, movedIn, pageIndex, placeOf } from "./highlights";

const READY = "[data-text-ready]";
/** The menu of a selection follows the text this long after the scrolling stops. */
const SETTLED = 200;

type Options = Pick<BookViewProps, "highlights" | "onSelection" | "onAnnotation" | "onHighlightMoved">;

/** Selecting text in the pages and finding the highlights on screen. */
export function usePdfAnnotations(scroller: RefObject<HTMLDivElement | null>, options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const selecting = useRef(false);
  /** Waits for the text of a page in the middle of the selection. */
  const waiting = useRef(false);
  const pressed = useRef(false);
  /** This press takes a selection away. */
  const dismissing = useRef(false);
  const settling = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Pages in the selection: if one left the screen and the DOM, the selection would break. */
  const [held, setHeld] = useState<number[]>([]);
  const [textTurn, setTextTurn] = useState(0);

  const report = useCallback(() => {
    const element = scroller.current;
    if (!element || pressed.current) return;
    const range = selectedIn(element);
    const pages = range ? pagesOf(element, range) : [];
    const layers = pages.flatMap((page) => element.querySelector<HTMLElement>(`[data-page="${page}"] ${READY}`) ?? []);
    waiting.current = pages.length > 0 && pages.length <= MAX_PAGES && layers.length < pages.length;
    if (waiting.current) return;
    const next = range && selectionOf(element, range, pages, layers);
    if (!next && !selecting.current) return;
    selecting.current = next !== null;
    latest.current.onSelection(next);
  }, [scroller]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const changed = () => {
      const range = selectedIn(element);
      const pages = range ? pagesOf(element, range) : [];
      // So many pages are refused anyway: only the ends have to stay.
      const next = pages.length > MAX_PAGES ? [pages[0] ?? 0, pages.at(-1) ?? 0] : pages;
      setHeld((current) => (current.join() === next.join() ? current : next));
      if (!range && selecting.current) report();
    };
    const later = () => setTimeout(report, 0);
    const down = () => {
      pressed.current = true;
      dismissing.current = selectedIn(element) !== null;
      element.toggleAttribute("data-selecting", true);
    };
    // Also when the button is released out of the window.
    const up = () => {
      if (!pressed.current) return;
      pressed.current = false;
      element.toggleAttribute("data-selecting", false);
      later();
    };
    const keyUp = (event: KeyboardEvent) => {
      if (event.shiftKey || event.key === "Shift" || event.ctrlKey) later();
    };
    element.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", up);
    document.addEventListener("keyup", keyUp);
    document.addEventListener("selectionchange", changed);
    return () => {
      clearTimeout(settling.current);
      element.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", up);
      document.removeEventListener("keyup", keyUp);
      document.removeEventListener("selectionchange", changed);
    };
  }, [scroller, report]);

  const { highlights } = options;
  const lookedFor = useRef(new Set<string>());
  useEffect(() => {
    if (waiting.current) report();
    for (const highlight of highlights) {
      const layer = scroller.current?.querySelector<HTMLElement>(`[data-page="${highlight.segment}"] ${READY}`);
      if (!layer || lookedFor.current.has(highlight.id)) continue;
      lookedFor.current.add(highlight.id);
      const place = movedIn(layer, highlight);
      if (place) latest.current.onHighlightMoved(highlight.id, place);
    }
  }, [highlights, textTurn, scroller, report]);

  return {
    held,
    onTextReady: useCallback(() => setTextTurn((turn) => turn + 1), []),
    /** The menu is where the selection was: it goes along once the scroll stops. */
    onScrolled: () => {
      if (!selecting.current) return;
      clearTimeout(settling.current);
      settling.current = setTimeout(report, SETTLED);
    },
    /** Whether the click was for a link, a highlight or a selection. */
    onClick: (event: MouseEvent): boolean => {
      const { target } = event;
      if (event.defaultPrevented || !(target instanceof Element) || target.closest("button, a")) return true;
      // The end of a selection is not a click.
      if (document.getSelection()?.isCollapsed === false || dismissing.current) return true;
      const id = highlightAt(target.closest("[data-page]"), event, highlights);
      const shown = id === null ? null : shownHighlight(scroller.current, id);
      if (shown) options.onAnnotation(shown);
      return shown !== null;
    },
    clearSelection: useCallback(() => {
      selecting.current = false;
      document.getSelection()?.removeAllRanges();
    }, []),
    nextHighlight: useCallback(
      (id: string | null): ShownAnnotation | null => {
        const shown = latest.current.highlights.flatMap((highlight) => shownHighlight(scroller.current, highlight.id) ?? []);
        const at = shown.findIndex((highlight) => highlight.id === id);
        return shown[at + 1] ?? shown[0] ?? null;
      },
      [scroller],
    ),
  };
}

/** The selection, if it is all in the pages. */
function selectedIn(scroller: HTMLElement): Range | null {
  const selection = document.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  return scroller.contains(range.commonAncestorContainer) ? range : null;
}

/** From the first page to the last one, also the ones in between that are not drawn. */
function pagesOf(scroller: HTMLElement, range: Range): number[] {
  const touched = Array.from(scroller.querySelectorAll("[data-page]")).filter((page) => range.intersectsNode(page));
  const [first, last] = [touched[0], touched.at(-1)];
  if (!first || !last) return [];
  const from = pageIndex(first);
  return Array.from({ length: pageIndex(last) - from + 1 }, (_, at) => from + at);
}

function selectionOf(scroller: HTMLElement, range: Range, pages: number[], layers: HTMLElement[]): BookSelection | null {
  const rects = textRects(range);
  const rect = rects.filter((one) => isOnScreen(one, scroller)).at(-1) ?? rects.at(-1);
  if (!rect) return null;
  // The pages in the middle are not drawn, so not even the text is known.
  if (pages.length > MAX_PAGES) return { place: null, whyNot: "errorInvalidAnchor", text: "", rect };
  const text = readable(range, " ");
  const place = placeOf(layers, range);
  return text && place ? { place, text: place.quote, rect } : null;
}

/** The newest one wins where two meet. */
function highlightAt(page: Element | null, { clientX, clientY }: MouseEvent, highlights: Highlight[]): string | null {
  if (!page) return null;
  const { left, top, width, height } = page.getBoundingClientRect();
  const x = (clientX - left) / width;
  const y = (clientY - top) / height;
  const index = pageIndex(page);
  const isHit = ({ anchor }: Highlight) =>
    "parts" in anchor &&
    anchor.parts.some((part) => part.page === index && part.rects.some((rect) => x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h));
  return highlights.filter(isHit).reduce<Highlight | null>((newest, one) => (newest && newest.createdAt > one.createdAt ? newest : one), null)?.id ?? null;
}

/** The end of the visible part of a highlight. */
function shownHighlight(scroller: HTMLElement | null, id: string): ShownAnnotation | null {
  if (!scroller) return null;
  const painted = Array.from(scroller.querySelectorAll<HTMLElement>("[data-highlight]")).filter(({ dataset }) => dataset.highlight === id);
  const rects = painted.flatMap((part) => Array.from(part.children, (line) => line.getBoundingClientRect()));
  const rect = rects.filter((one) => isOnScreen(one, scroller)).at(-1);
  return rect ? { kind: "highlight", id, rect } : null;
}

function isOnScreen({ top, bottom }: DOMRect, scroller: HTMLElement): boolean {
  const box = scroller.getBoundingClientRect();
  return bottom > box.top && top < box.bottom;
}
