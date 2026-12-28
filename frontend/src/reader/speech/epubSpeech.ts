import type { FoliateView } from "../../vendor/foliate-js/view.js";
import { markRange, offsetOf, rangeAt } from "../textMatch";
import { type Sentence, sentencesOf } from "./sentences";
import type { SpeechCursor, SpeechSource, SpokenSentence } from "./types";

export const READING_MARK = "reading";

interface Options {
  view: FoliateView;
  language: string | null;
  /** What is on screen, as the last relocation said. */
  visible: () => Range | null;
}

/** A sentence that also says where it is in the page. */
export interface BookSentence extends SpokenSentence {
  sentence: Sentence;
  doc: Document;
  /** The word at `index` of `text` is on the page the book shows. */
  isOnScreen(index: number): boolean;
}

interface EpubCursor extends SpeechCursor {
  next(): Promise<BookSentence | null>;
}

export interface EpubSpeech extends SpeechSource {
  open(): EpubCursor;
  hasSelection(): boolean;
}

/** EPUB and TXT: the sentences of each section, turning the pages as they are said. */
export function epubSpeech({ view, language, visible }: Options): EpubSpeech {
  return {
    open: () => cursor(view, language, visible),
    hasSelection: () => view.renderer?.getContents()[0]?.doc.getSelection()?.isCollapsed === false,
  };
}

function cursor(view: FoliateView, language: string | null, visible: () => Range | null): EpubCursor {
  const current = () => view.renderer?.getContents()[0];
  let index = -1;
  let queue: Sentence[] = [];
  let marked: Document | null = null;
  // The page whose sentences are in the queue.
  let loaded: Document | null = null;

  const load = (from: number) => {
    const contents = current();
    const body = contents?.doc.body;
    index = contents?.index ?? 0;
    loaded = contents?.doc ?? null;
    queue = body ? sentencesOf(body, language).filter((sentence) => sentence.end > from) : [];
  };
  /** The selection or, without one, the first sentence that starts on screen. */
  const start = () => {
    const body = current()?.doc.body;
    if (!body) return load(0);
    const selection = body.ownerDocument.getSelection();
    if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      load(offsetOf(body, range.startContainer, range.startOffset));
      selection.removeAllRanges();
      return;
    }
    const screen = visible();
    if (!screen || screen.startContainer.ownerDocument !== body.ownerDocument) return load(0);
    const top = offsetOf(body, screen.startContainer, screen.startOffset);
    const bottom = offsetOf(body, screen.endContainer, screen.endOffset);
    load(top);
    // One that began on the page before is left out, unless it is all there is.
    const inside = queue.findIndex((sentence) => sentence.start >= top && sentence.start < bottom);
    if (inside > 0) queue = queue.slice(inside);
  };

  /** Goes to the next section that is part of the reading; false at the end of the book. */
  const nextSection = async () => {
    const sections = view.book?.sections ?? [];
    let next = index + 1;
    while (sections[next]?.linear === "no") next++;
    if (next >= sections.length || !view.renderer) return false;
    await view.renderer.goTo({ index: next, anchor: () => 0 });
    load(0);
    index = next;
    return true;
  };

  const isSeen = (range: Range) => {
    const screen = visible();
    const sameDoc = screen?.startContainer.ownerDocument === range.startContainer.ownerDocument;
    return sameDoc && screen?.isPointInRange(range.endContainer, range.endOffset) === true;
  };
  /** Turns to the page of `offset` when it is not the one on screen. */
  const reveal = (doc: Document, offset: number) => {
    const range = rangeAt(doc.body, offset, offset + 1);
    if (!isSeen(range)) void view.renderer?.scrollToAnchor(range);
  };

  const clear = () => marked?.defaultView?.CSS?.highlights?.delete(READING_MARK);

  return {
    async next() {
      // A link inside the book goes elsewhere on its own.
      if (index < 0 || current()?.doc !== loaded) start();
      while (queue.length === 0) if (!(await nextSection())) return null;
      const sentence = queue.shift() as Sentence;
      const doc = current()?.doc;
      if (!doc) return null;
      return {
        text: sentence.text,
        sentence,
        doc,
        isOnScreen(at) {
          const offset = sentence.offsetAt(at);
          return isSeen(rangeAt(doc.body, offset, offset + 1));
        },
        show() {
          clear();
          marked = doc;
          markRange(rangeAt(doc.body, sentence.start, sentence.end), READING_MARK);
          reveal(doc, sentence.start);
        },
        follow: (at) => reveal(doc, sentence.offsetAt(at)),
      };
    },
    clear,
  };
}
