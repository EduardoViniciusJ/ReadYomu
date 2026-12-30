// Highlights and notes over an EPUB or TXT on screen. Nothing is added to the book's
// page: the highlights are drawn by foliate's overlayer, outside the frame.
import type { BookFormat, BookNote, Highlight, HighlightPlace, PassagePlace, PassageRequest } from "../../contracts";
import type { FoliateOverlayer, FoliateView } from "../../vendor/foliate-js/view.js";
import { boxAround } from "../translate/anchor";
import { contextOf, findAgain, firstRect, readable, sameText, type Span, spanOf, textRects } from "../annotations/quote";
import { rangeAt } from "../textMatch";
import { createGesture } from "../marker/gesture";
import type { BookSelection, BookViewProps, ShownAnnotation } from "../types";
import { drawHighlight } from "./highlightDrawing";
import type { Places } from "./places";
import { sentenceOf } from "../vocabulary/sentenceOf";
import { createWordPainter } from "../vocabulary/wordPainter";

/** Chapters looked at, nearest first, when the text left its own. */
const NEIGHBORS = [1, -1, 2, -2];

export interface NoteMark {
  id: string;
  /** From the top of the app's screen. */
  top: number;
}

type Listeners = Pick<BookViewProps, "onSelection" | "onAnnotation" | "onHighlightMoved" | "onHighlightLost" | "vocabulary">;

interface Page {
  index: number;
  doc: Document;
  overlayer: FoliateOverlayer;
}

/** The annotations of one open book. `columnWidth` and `listeners` give the latest ones. */
export class EpubAnnotations {
  #highlights: Highlight[] = [];
  #notes: BookNote[] = [];
  /** Where each highlight is in the page on screen, and the anchor that says so. */
  #ranges = new Map<string, { anchor: Highlight["anchor"]; range: Range }>();
  #painted: Document | null = null;
  #drawn = new Set<string>();
  /** Already looked for, so a text that is not there is not looked for at every page. */
  #lookedFor = new Set<string>();
  #selecting = false;
  /** Underlines the saved words of the chapter on screen. */
  readonly #words = createWordPainter();
  /** Says whether the selection is one the marker mode may paint. */
  readonly #gesture = createGesture();
  #closed = false;
  /** This press takes a selection away. */
  #dismissing = false;
  /** The highlight that blinks once it is drawn. */
  #flashing: string | null = null;

  constructor(
    private readonly view: FoliateView,
    private readonly places: Places,
    private readonly format: BookFormat,
    private readonly columnWidth: () => number,
    private readonly listeners: () => Listeners,
    /** A click on nothing in particular, `x` pixels from the left of the app. */
    private readonly onEmptyClick: (x: number) => void = () => {},
  ) {}

  close() {
    this.#closed = true;
    this.#words.clear();
  }

  /** The saved words changed, or another chapter came. */
  paintWords() {
    const bodies = (this.view.renderer?.getContents() ?? []).flatMap(({ doc }) => doc?.body ?? []);
    this.#words.paint(bodies, this.listeners().vocabulary?.words ?? []);
  }

  /** The saved ones changed. */
  update(highlights: Highlight[], notes: BookNote[]) {
    this.#highlights = highlights;
    this.#notes = notes;
    this.#paint();
  }

  /** The book stopped in a place, maybe in another chapter. */
  moved() {
    if (this.#page()?.doc !== this.#painted) this.#paint();
    if (this.#selecting) this.#reportSelection(this.view.renderer?.getContents()[0]?.doc);
  }

  /** Listens to a chapter that was just loaded, after foliate's own listeners. */
  watch(doc: Document) {
    const later = () => setTimeout(() => this.#reportSelection(doc), 0);
    doc.addEventListener("pointerdown", (event) => {
      this.#dismissing = this.#selecting;
      this.#gesture.down(event);
    });
    doc.addEventListener("pointerup", (event) => {
      this.#gesture.up(event);
      later();
    });
    doc.addEventListener("keyup", (event) => {
      this.#gesture.keyUp(event);
      if (event.shiftKey || event.key === "Shift" || event.ctrlKey) later();
    });
    doc.addEventListener("selectionchange", () => {
      if (this.#selecting && doc.getSelection()?.isCollapsed !== false) this.#reportSelection(doc);
    });
    doc.addEventListener("click", (event) => {
      // A link wins, and the end of a selection is not a click.
      if (event.defaultPrevented || doc.getSelection()?.isCollapsed === false) return;
      const [id] = this.#page()?.overlayer.hitTest(event) ?? [];
      const shown = id && this.#shown(id);
      if (shown) return this.listeners().onAnnotation(shown);
      const { left, top, scale } = this.#frame(doc);
      const word = this.#dismissing ? null : this.#words.wordAt(doc, event.clientX, event.clientY);
      if (word) {
        const { rect } = word;
        const onApp = new DOMRect(left + rect.left * scale, top + rect.top * scale, rect.width * scale, rect.height * scale);
        return this.listeners().vocabulary?.onWord(word.word, onApp);
      }
      if (!this.#dismissing) this.onEmptyClick(left + event.clientX * scale);
    });
  }

  clearSelection() {
    for (const { doc } of this.view.renderer?.getContents() ?? []) doc.getSelection()?.removeAllRanges();
    this.#selecting = false;
  }

  /** Blinks a highlight, now or once its chapter is drawn. */
  flash(id: string) {
    this.#flashing = id;
    this.#paint();
  }

  nextHighlight(id: string | null): ShownAnnotation | null {
    const shown = this.#highlights.flatMap((highlight) => this.#shown(highlight.id) ?? []);
    const at = shown.findIndex((highlight) => highlight.id === id);
    return shown[at + 1] ?? shown[0] ?? null;
  }

  /** What a highlight of this part of the chapter on screen keeps. */
  placeAt(range: Range): HighlightPlace | null {
    const page = this.#page();
    return page && range.startContainer.ownerDocument === page.doc ? this.#placeOf(page.index, page.doc.body, range) : null;
  }

  /** The highlights over this part of the chapter on screen, and where they are in its text. */
  highlightsIn(range: Range): (Span & { id: string })[] {
    const { startContainer } = range;
    return this.#highlights.flatMap(({ id }) => {
      const found = this.#ranges.get(id)?.range;
      if (!found || found.startContainer.ownerDocument !== startContainer.ownerDocument) return [];
      const overlaps = found.compareBoundaryPoints(Range.START_TO_END, range) > 0 && found.compareBoundaryPoints(Range.END_TO_START, range) < 0;
      const span = overlaps && spanOf((startContainer.ownerDocument as Document).body, found);
      return span ? [{ id, ...span }] : [];
    });
  }

  /** Where the highlights of the chapter on screen are. */
  highlightRanges(): Range[] {
    const doc = this.#page()?.doc;
    return [...this.#ranges.values()].flatMap(({ range }) => (range.startContainer.ownerDocument === doc ? [range] : []));
  }

  /** The notes of the page on screen, in reading order. */
  noteMarks(): NoteMark[] {
    const page = this.#page();
    if (!page) return [];
    return this.#notes.flatMap(({ id, anchor }) => {
      const range = anchor && "cfi" in anchor && this.#resolve(anchor.cfi, page);
      if (!range) return [];
      // The place is the start of what was on screen when the note was written.
      range.setEnd(page.doc.body, page.doc.body.childNodes.length);
      const first = firstRect(range);
      const rect = first && onScreen([first], this.#frame(page.doc), this.#column())[0];
      return rect ? [{ id, top: rect.top }] : [];
    });
  }

  #page(): Page | null {
    const { index, doc, overlayer } = this.view.renderer?.getContents()[0] ?? {};
    return overlayer && doc?.body && index !== undefined ? { index, doc, overlayer } : null;
  }

  #paint() {
    const page = this.#page();
    if (!page || this.#closed) return;
    if (page.doc !== this.#painted) {
      this.#ranges.clear();
      this.#drawn.clear();
      this.#painted = page.doc;
      this.paintWords();
    }
    const here = this.#highlights.filter((highlight) => this.places.find(startOf(highlight)).index === page.index);
    for (const id of this.#drawn) {
      if (here.some((highlight) => highlight.id === id)) continue;
      page.overlayer.remove(id);
      this.#drawn.delete(id);
      this.#ranges.delete(id);
    }
    for (const highlight of here) {
      const range = this.#rangeOf(highlight, page);
      if (!range) continue;
      page.overlayer.add(highlight.id, { getClientRects: () => textRects(range) as unknown as DOMRectList }, drawHighlight(highlight.color, highlight.note !== null, highlight.id === this.#flashing));
      this.#drawn.add(highlight.id);
      if (highlight.id === this.#flashing) this.#flashing = null;
    }
  }

  #rangeOf(highlight: Highlight, page: Page): Range | null {
    const known = this.#ranges.get(highlight.id);
    if (known && known.anchor === highlight.anchor) return known.range;
    const range = this.#saved(highlight, page) ?? this.#lookFor(highlight, page);
    if (range) this.#ranges.set(highlight.id, { anchor: highlight.anchor, range });
    return range;
  }

  /** The saved place, if the text there is still the same. */
  #saved({ anchor, quote, orphan }: Highlight, page: Page): Range | null {
    if (orphan || !("cfi" in anchor)) return null;
    const range = this.#resolve(anchor.cfi, page);
    return range && sameText(range.toString(), quote) ? range : null;
  }

  /** A TXT split in other sections has other CFIs, but the place in the file is the same. */
  #inFile({ segment, anchor, quote }: Highlight, page: Page): Range | null {
    if (!("start" in anchor)) return null;
    const [start, end] = [anchor.start, anchor.end].map((offset) => this.places.find({ segment, offset }));
    if (!start || end?.index !== start.index) return null;
    const range = rangeAt(page.doc.body, start.offset, end.offset);
    return sameText(range.toString(), quote) ? range : null;
  }

  /** Looks for the text in this chapter, then in its neighbors, and tells where it is now. */
  #lookFor(highlight: Highlight, page: Page): Range | null {
    const { id } = highlight;
    if (this.#lookedFor.has(id)) return null;
    this.#lookedFor.add(id);
    const found = this.#inFile(highlight, page) ?? findAgain(page.doc.body, highlight, this.places.find(startOf(highlight)).offset);
    if (found) {
      const place = this.#placeOf(page.index, page.doc.body, found);
      if (place) this.listeners().onHighlightMoved(id, place);
      return found;
    }
    void this.#lookAround(highlight, page.index)
      .catch(() => undefined)
      .then((place) => {
        // Undefined: a chapter could not be read, so nothing is known.
        if (this.#closed || place === undefined) return;
        if (place) this.listeners().onHighlightMoved(id, place);
        else if (!highlight.orphan) this.listeners().onHighlightLost(id);
      });
    return null;
  }

  async #lookAround(highlight: Highlight, from: number): Promise<HighlightPlace | null> {
    for (const step of NEIGHBORS) {
      const index = from + step;
      const body = await this.#bodyOf(index);
      if (!body) continue;
      const found = findAgain(body, highlight, 0);
      const place = found && this.#placeOf(index, body, found);
      if (place) return place;
    }
    return null;
  }

  /** Where a passage Rust found is, in any chapter. Null when the text there is not the same. */
  async locate({ parts }: PassageRequest): Promise<PassagePlace> {
    // Its pages have nothing to draw a highlight on.
    if (this.view.book.rendition?.layout === "pre-paginated") return "fixed_layout";
    const [part] = parts;
    if (!part || parts.length > 1) return null;
    const { segment, text } = part;
    const [start, end] = [part.start, part.end].map((offset) => this.places.find({ segment, offset }));
    // A long TXT is shown in sections, and a highlight is in one of them.
    if (!start || start.index !== end?.index) return null;
    const body = await this.#bodyOf(start.index);
    if (!body || this.#closed) return null;
    const range = rangeAt(body, start.offset, end.offset);
    return sameText(range.toString(), text) ? this.#placeOf(start.index, body, range) : null;
  }

  /** The text of a chapter as the page shows it, without showing it. */
  async #bodyOf(index: number): Promise<HTMLElement | null> {
    const { body } = (await this.view.book.sections[index]?.createDocument()) ?? {};
    // The page on screen has these empty (clean.ts).
    for (const unseen of body?.querySelectorAll("script, style") ?? []) unseen.textContent = "";
    return body ?? null;
  }

  #resolve(cfi: string, page: Page): Range | null {
    try {
      const { index, anchor } = this.view.resolveCFI(cfi);
      return index === page.index ? anchor(page.doc) : null;
    } catch {
      return null;
    }
  }

  #placeOf(index: number, body: HTMLElement, range: Range): HighlightPlace | null {
    const span = spanOf(body, range);
    if (!span) return null;
    const exact = rangeAt(body, span.start, span.end);
    const locator = this.places.locate({ index, offset: span.start });
    const cfi = this.view.getCFI(index, exact);
    const end = this.places.locate({ index, offset: span.end }).offset;
    const anchor = this.format === "txt" ? { cfi, start: locator.offset, end } : { cfi };
    return { ...locator, anchor, quote: readable(exact), ...contextOf(body.textContent ?? "", span) };
  }

  #reportSelection(doc: Document | undefined) {
    const selection = doc?.getSelection();
    const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
    const next = range && doc && !this.#closed ? this.#selectionOf(doc, range) : null;
    if (!next && !this.#selecting) return;
    this.#selecting = next !== null;
    this.listeners().onSelection(next);
  }

  #selectionOf(doc: Document, range: Range): BookSelection | null {
    const text = readable(range);
    const rects = onScreen(textRects(range), this.#frame(doc), this.#column());
    const rect = rects.at(-1);
    if (!text || !rect) return null;
    const page = this.#page();
    const span = page && spanOf(doc.body, range);
    // Rust cuts its raw text: the end comes from there, not from the readable text.
    const end = page && span ? this.places.locate({ index: page.index, offset: span.end }) : undefined;
    const marked = this.#gesture.markable() ? { markable: true, unchanged: this.#gesture.unchanged() } : {};
    const sentence = () => sentenceOf(range, doc.body, doc.documentElement.lang || null);
    return { place: page && this.#placeOf(page.index, doc.body, range), end, text, rect, area: boxAround(rects), sentence, ...marked };
  }

  /** The end of the visible part of a highlight; null when it is in another page. */
  #shown(id: string): ShownAnnotation | null {
    const range = this.#ranges.get(id)?.range;
    const doc = range?.startContainer.ownerDocument;
    const rect = range && doc && onScreen(textRects(range), this.#frame(doc), this.#column()).at(-1);
    return rect ? { kind: "highlight", id, rect } : null;
  }

  /** The frame is as wide as the whole chapter, so it starts out of the screen. */
  #frame(doc: Document): Frame {
    const frame = doc.defaultView?.frameElement as HTMLElement | null | undefined;
    const { left, top, width } = frame?.getBoundingClientRect() ?? new DOMRect();
    // A fixed-layout page is drawn smaller or larger than its own size.
    return { left, top, scale: (frame && width / frame.offsetWidth) || 1 };
  }

  /** Where the text shows. The next page waits right beside it. A fixed-layout page has no column. */
  #column(): DOMRect {
    const { left, top, width, height } = this.view.getBoundingClientRect();
    const column = this.#page() ? Math.min(this.columnWidth(), width) : width;
    return new DOMRect(left + (width - column) / 2, top, column, height);
  }
}

interface Frame {
  left: number;
  top: number;
  scale: number;
}

/** A TXT knows its place in the file, which holds when the sections change. */
function startOf({ segment, offset, anchor }: Highlight) {
  return "start" in anchor ? { segment, offset: anchor.start } : { segment, offset };
}

/** The rectangles in the visible page, in the app's coordinates. */
function onScreen(rects: DOMRect[], { left, top, scale }: Frame, column: DOMRect): DOMRect[] {
  return rects
    .map((rect) => new DOMRect(left + rect.left * scale, top + rect.top * scale, rect.width * scale, rect.height * scale))
    .filter((rect) => {
      const middle = rect.left + rect.width / 2;
      const inColumn = middle >= column.left && middle <= column.right;
      // Scrolling, the rest of the chapter is above and below.
      return inColumn && rect.top + rect.height >= column.top && rect.top <= column.top + column.height;
    });
}
