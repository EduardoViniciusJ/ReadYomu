import { markRange, offsetOf, rangeAt } from "../textMatch";
import { READING_MARK } from "./epubSpeech";
import { type Sentence, sentencesOf } from "./sentences";
import type { SpeechCursor, SpeechSource } from "./types";

/** A page that takes longer than this to have its text ends the reading. */
const TIMEOUT_MS = 10_000;

export interface PdfPages {
  /** The scrolling element with the pages. */
  element(): HTMLElement | null;
  count(): number;
  /** The page at the top of the screen, from 0. */
  current(): number;
  /** Scrolls to a page as reading on does, not as a jump. */
  readTo(page: number): void;
}

/** PDF: the sentences of the text layer of each page. */
export function pdfSpeech(pages: PdfPages, language: string | null): SpeechSource {
  return { open: () => cursor(pages, language) };
}

function cursor(pages: PdfPages, language: string | null): SpeechCursor {
  let page = -1;
  let queue: Sentence[] = [];
  let marked: Document | null = null;

  const layerOf = (number: number) =>
    pages.element()?.querySelector<HTMLElement>(`[data-page="${number}"] [data-text-ready]`) ?? null;

  /** The text of a page, scrolling there first when it is not drawn. */
  const textOf = (number: number) => {
    const element = pages.element();
    const ready = layerOf(number);
    if (ready || !element) return Promise.resolve(ready);
    return new Promise<HTMLElement | null>((resolve, reject) => {
      const observer = new MutationObserver(() => {
        const layer = layerOf(number);
        if (!layer) return;
        done();
        resolve(layer);
      });
      const timer = setTimeout(() => {
        done();
        reject(new Error("timeout"));
      }, TIMEOUT_MS);
      const done = () => {
        observer.disconnect();
        clearTimeout(timer);
      };
      observer.observe(element, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-text-ready"] });
      // One already being drawn is on screen: scrolling would only lose the place.
      if (!element.querySelector(`[data-page="${number}"] [data-text-layer]`)) pages.readTo(number);
    });
  };

  const load = async (number: number) => {
    const layer = await textOf(number);
    page = number;
    queue = layer ? sentencesOf(layer, language) : [];
    return layer;
  };

  /** From the selection or, without one, from the first sentence on screen. */
  const start = async () => {
    const selection = pages.element()?.ownerDocument.getSelection();
    const selected = selection && !selection.isCollapsed && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    const node = selected?.startContainer;
    const holder = (node instanceof Element ? node : node?.parentElement)?.closest("[data-text-ready]");
    const chosen = holder && pages.element()?.contains(holder) ? holder.closest("[data-page]") : null;
    const layer = await load(chosen ? Number(chosen.getAttribute("data-page")) : pages.current());
    if (!layer) return;
    if (chosen && selected) {
      const from = offsetOf(layer, selected.startContainer, selected.startOffset);
      queue = queue.filter((sentence) => sentence.end > from);
      selection?.removeAllRanges();
      return;
    }
    const top = pages.element()?.getBoundingClientRect().top ?? 0;
    const first = queue.findIndex((sentence) => {
      const range = rangeAt(layer, sentence.start, sentence.end);
      // jsdom has no layout, so no rectangles.
      return !range.getBoundingClientRect || range.getBoundingClientRect().top >= top;
    });
    if (first > 0) queue = queue.slice(first);
  };

  /** Scrolls until `range` is comfortably on screen. */
  const reveal = (range: Range) => {
    const element = pages.element();
    if (!element || !range.getBoundingClientRect) return;
    const below = range.getBoundingClientRect().top - element.getBoundingClientRect().top;
    if (below < 0 || below > element.clientHeight * 0.85) element.scrollTop += below - element.clientHeight / 3;
  };

  const clear = () => marked?.defaultView?.CSS?.highlights?.delete(READING_MARK);

  return {
    async next() {
      if (page < 0) await start();
      while (queue.length === 0) {
        if (page + 1 >= pages.count()) return null;
        await load(page + 1);
      }
      const sentence = queue.shift() as Sentence;
      const number = page;
      // Zooming draws the text again: the range is found again each time.
      const rangeOf = (from: number, to: number) => {
        const layer = layerOf(number);
        return layer && rangeAt(layer, from, to);
      };
      return {
        text: sentence.text,
        show() {
          clear();
          if (!layerOf(number)) pages.readTo(number);
          const range = rangeOf(sentence.start, sentence.end);
          if (!range) return;
          marked = range.startContainer.ownerDocument;
          markRange(range, READING_MARK);
          reveal(range);
        },
        follow(at) {
          const offset = sentence.offsetAt(at);
          const range = rangeOf(offset, offset + 1);
          if (range) reveal(range);
        },
      };
    },
    clear,
  };
}
