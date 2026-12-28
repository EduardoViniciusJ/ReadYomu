import { markRange, offsetOf, rangeAt } from "../textMatch";
import { isShownIn, layersOf } from "../pdf/sheets";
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
  /** The same, to the half of a page that shows a range of its text. */
  turnTo?(page: number, layer: Element, range: Range): void;
}

/** PDF: the sentences of the text layer of each page. */
export function pdfSpeech(pages: PdfPages, language: string | null): SpeechSource {
  return { open: () => cursor(pages, language) };
}

function cursor(pages: PdfPages, language: string | null): SpeechCursor {
  let page = -1;
  let queue: Sentence[] = [];
  let marked: Document | null = null;

  /** One for each half on screen, all with the whole text of the page. */
  const layers = (number: number) => {
    const element = pages.element();
    return element ? layersOf(element, number) : [];
  };
  const layerOf = (number: number) => layers(number)[0] ?? null;

  /** Waits for a text that is being drawn. */
  const waitFor = <T,>(element: HTMLElement, find: () => T | null, ask: () => void) =>
    new Promise<T>((resolve, reject) => {
      const observer = new MutationObserver(() => {
        const found = find();
        if (found === null) return;
        done();
        resolve(found);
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
      ask();
    });

  /** The text of a page, scrolling there first when it is not drawn. */
  const textOf = (number: number): Promise<HTMLElement | null> => {
    const element = pages.element();
    const ready = layerOf(number);
    if (ready || !element) return Promise.resolve(ready);
    return waitFor(element, () => layerOf(number), () => {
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
    // Of the two halves of a page, the one at the top of the screen.
    const half = layers(page).find((one) => (one.closest("[data-half]")?.getBoundingClientRect().bottom ?? Infinity) > top + 1) ?? layer;
    const first = queue.findIndex((sentence) => {
      const range = rangeAt(half, sentence.start, sentence.end);
      if (!isShownIn(half, range)) return false;
      // jsdom has no layout, so no rectangles.
      return !range.getBoundingClientRect || range.getBoundingClientRect().top >= top;
    });
    if (first > 0) queue = queue.slice(first);
    // Nothing more to read in this half: what is left of the page came before it.
    else if (first < 0 && half.closest("[data-half]")) queue = [];
  };

  /** Scrolls until `range` is comfortably on screen. */
  const reveal = (range: Range) => {
    const element = pages.element();
    if (!element || !range.getBoundingClientRect) return;
    const below = range.getBoundingClientRect().top - element.getBoundingClientRect().top;
    if (below < 0 || below > element.clientHeight * 0.85) element.scrollTop += below - element.clientHeight / 3;
  };

  /** The last thing to be shown; what was still waiting gives up. */
  let turn = 0;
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
      /** In the half of the page that shows its start, if it is there. */
      const find = (from: number, to: number) => {
        const found = layers(number).map((layer) => ({ layer, range: rangeAt(layer, from, to) }));
        const shown = found.find(({ layer, range }) => isShownIn(layer, range));
        return shown ? { ...shown, isShown: true } : found[0] && { ...found[0], isShown: false };
      };
      const mark = (layer: Element) => {
        const range = rangeAt(layer, sentence.start, sentence.end);
        clear();
        marked = range.startContainer.ownerDocument;
        markRange(range, READING_MARK);
      };
      /** Turns to the other half when the letter is there, and marks the sentence in it. */
      const reach = (from: number, to: number) => {
        const asked = ++turn;
        const found = find(from, to);
        const element = pages.element();
        if (!found || !element) return;
        if (found.isShown) return reveal(found.range);
        const { layer, range } = found;
        const arrived = () => {
          if (asked !== turn) return true;
          const next = find(from, to);
          if (!next?.isShown) return null;
          mark(next.layer);
          reveal(next.range);
          return true;
        };
        waitFor(element, arrived, () => pages.turnTo?.(number, layer, range)).catch(() => {});
      };
      return {
        text: sentence.text,
        show() {
          clear();
          if (!layerOf(number)) pages.readTo(number);
          const found = find(sentence.start, sentence.end);
          if (!found) return;
          mark(found.layer);
          reach(sentence.start, sentence.end);
        },
        follow(at) {
          const offset = sentence.offsetAt(at);
          reach(offset, offset + 1);
        },
      };
    },
    clear: () => {
      turn++;
      clear();
    },
  };
}
