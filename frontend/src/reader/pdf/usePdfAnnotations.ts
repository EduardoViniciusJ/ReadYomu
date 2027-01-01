import { type MouseEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { Highlight } from "../../contracts";
import { readable, textRects } from "../annotations/quote";
import { createGesture } from "../marker/gesture";
import { boxAround } from "../translate/anchor";
import type { BookSelection, BookViewProps, ShownAnnotation } from "../types";
import { MAX_PAGES, movedIn, placeOf } from "./highlights";
import { layersOf, pageIndex, pointIn, sheetOf } from "./sheets";
import { sentenceOf } from "../vocabulary/sentenceOf";
import { createWordPainter } from "../vocabulary/wordPainter";

/** The menu of a selection follows the text this long after the scrolling stops. */
const SETTLED = 200;

type Options = Pick<BookViewProps, "highlights" | "onSelection" | "onAnnotation" | "onHighlightMoved" | "vocabulary">;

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
  /** Says whether the selection is one the marker mode may paint. */
  const gesture = useRef(createGesture());
  const settling = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Pages in the selection: if one left the screen and the DOM, the selection would break. */
  const [held, setHeld] = useState<number[]>([]);
  const [textTurn, setTextTurn] = useState(0);

  const report = useCallback(() => {
    const element = scroller.current;
    if (!element || pressed.current) return;
    const range = selectedIn(element);
    const pages = range ? pagesOf(element, range) : [];
    const drawn = pages.map((page) => layersOf(element, page));
    waiting.current = pages.length <= MAX_PAGES && drawn.some((layers) => layers.length === 0);
    if (waiting.current) return;
    // Of two halves with the same text, the ones the selection goes through.
    const layers = range ? drawn.flat().filter((layer) => range.intersectsNode(layer)) : [];
    const found = range && selectionOf(element, range, pages, layers);
    const next = found && gesture.current.markable() ? { ...found, markable: true, unchanged: gesture.current.unchanged() } : found;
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
    const down = (event: PointerEvent) => {
      gesture.current.down(event);
      pressed.current = true;
      dismissing.current = selectedIn(element) !== null;
      element.toggleAttribute("data-selecting", true);
    };
    // Also when the button is released out of the window.
    const up = (event: Event) => {
      // Cancelled or out of the window: nothing says where it ended.
      gesture.current.up(event.type === "pointerup" ? (event as PointerEvent) : undefined);
      if (!pressed.current) return;
      pressed.current = false;
      element.toggleAttribute("data-selecting", false);
      later();
    };
    const keyUp = (event: KeyboardEvent) => {
      gesture.current.keyUp(event);
      if (event.shiftKey || event.key === "Shift" || event.ctrlKey) later();
    };
    // From one half of a page to the other, the browser has part of the text twice.
    const copy = (event: ClipboardEvent) => {
      const range = selectedIn(element);
      const layers = range ? pagesOf(element, range).flatMap((page) => layersOf(element, page)).filter((layer) => range.intersectsNode(layer)) : [];
      const isTwice = layers.some((layer, at) => at > 0 && layer.closest("[data-half]") && pageOf(layer) === pageOf(layers[at - 1] as HTMLElement));
      const place = range && isTwice && layers.length <= 2 * MAX_PAGES ? placeOf(layers, range) : null;
      if (!place) return;
      event.clipboardData?.setData("text/plain", place.quote);
      event.preventDefault();
    };
    element.addEventListener("pointerdown", down);
    document.addEventListener("copy", copy);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", up);
    document.addEventListener("keyup", keyUp);
    document.addEventListener("selectionchange", changed);
    return () => {
      clearTimeout(settling.current);
      element.removeEventListener("pointerdown", down);
      document.removeEventListener("copy", copy);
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
      const [layer] = scroller.current ? layersOf(scroller.current, highlight.segment) : [];
      // A scanned page may still be waiting for its text.
      if (!layer?.textContent || lookedFor.current.has(highlight.id)) continue;
      lookedFor.current.add(highlight.id);
      const place = movedIn(layer, highlight);
      if (place) latest.current.onHighlightMoved(highlight.id, place);
    }
  }, [highlights, textTurn, scroller, report]);

  const [painter] = useState(createWordPainter);
  const words = options.vocabulary?.words;
  useEffect(() => {
    const layers = scroller.current?.querySelectorAll<HTMLElement>(".pdf-text-layer[data-text-ready]") ?? [];
    painter.paint(Array.from(layers), words ?? []);
  }, [words, textTurn, scroller, painter]);
  useEffect(() => () => painter.clear(), [painter]);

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
      if (shown) return true;
      const word = painter.wordAt(document, event.clientX, event.clientY);
      if (word) options.vocabulary?.onWord(word.word, word.rect);
      return word !== null;
    },
    clearSelection: useCallback(() => {
      selecting.current = false;
      const selection = document.getSelection();
      // The page of the app has one selection: it may be of the other side, or the cursor of a note.
      const isHere = [selection?.anchorNode, selection?.focusNode].some((node) => node && scroller.current?.contains(node));
      if (isHere) selection?.removeAllRanges();
    }, [scroller]),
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

const pageOf = (layer: HTMLElement) => pageIndex(layer.closest("[data-page]") ?? layer);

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
  const onScreen = rects.filter((one) => isOnScreen(one, scroller));
  const rect = onScreen.at(-1) ?? rects.at(-1);
  if (!rect) return null;
  // The pages in the middle are not drawn, so not even the text is known.
  if (pages.length > MAX_PAGES) return { place: null, whyNot: "errorInvalidAnchor", text: "", rect };
  const text = readable(range, " ");
  const place = placeOf(layers, range);
  if (!text || !place) return null;
  const layer = layers.find((one) => one.contains(range.startContainer));
  return { place, text: place.quote, lines: readable(range), rect, area: onScreen.length > 0 ? boxAround(onScreen) : rect, sentence: () => (layer ? sentenceOf(range, layer, null) : "") };
}

/** The newest one wins where two meet. */
function highlightAt(page: Element | null, { clientX, clientY }: MouseEvent, highlights: Highlight[]): string | null {
  if (!page) return null;
  const { x, y } = pointIn(sheetOf(page), { x: clientX, y: clientY });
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
  const rects = painted.flatMap((part) => {
    const half = part.closest("[data-half]")?.getBoundingClientRect();
    const lines = Array.from(part.children, (line) => line.getBoundingClientRect());
    // The other half of the page has it too, out of sight.
    return half ? lines.filter(({ left, right }) => right > half.left && left < half.right) : lines;
  });
  const rect = rects.filter((one) => isOnScreen(one, scroller)).at(-1);
  return rect ? { kind: "highlight", id, rect } : null;
}

function isOnScreen({ top, bottom }: DOMRect, scroller: HTMLElement): boolean {
  const box = scroller.getBoundingClientRect();
  return bottom > box.top && top < box.bottom;
}
