import type { Backend, BookLocator, BookNote, BookSummary, Highlight, HighlightPlace, PassagePlace, PassageRequest, PrintedPages, ReadingSettings, SearchHit } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import type { Footnote } from "./epub/footnotes";
import type { SpeechSource } from "./speech/types";
import type { SpeedSource } from "./speed/types";
import type { TextWatcher } from "./translate/watchText";

/** One entry of the table of contents. `href` is whatever the view understands. */
export interface TocItem {
  label: string;
  href: string;
  subitems?: TocItem[];
  /** Where it starts, once the view knows the pages; null when it cannot tell. */
  page?: string | null;
  /** Where it starts, on the scale of `BookLocation.progress`; absent when the view cannot tell. */
  start?: number;
}

/** Where the reader is now, as the view reports it. */
export interface BookLocation {
  /** From 0 to 1. */
  progress: number;
  /** Label of the current chapter, if the book has one. */
  chapter: string | null;
  /** `href` of the current TOC entry, to highlight it. */
  tocHref: string | null;
  /** Progress where the next chapter starts; null when the book has no table of contents. */
  chapterEnd?: number | null;
  /** Null while the app does not know the pages, or when the book has none. */
  page: BookPage | null;
  /** First and last point on screen. */
  visible: {
    start: BookLocator;
    end: BookLocator;
    /** Whether a place is on screen, when the order of the places does not tell: a PDF with its pages split or turned. */
    has?: (place: BookLocator) => boolean;
    /** Goes up in the order of reading, also when the order of the places does not tell. Another function when it changes. */
    order?: (place: BookLocator) => number;
  };
}

/** Pages are text: a publisher may number them in roman. */
export interface BookPage {
  /** Null before the first page the publisher marked. */
  current: string | null;
  last: string;
  /** Estimated from the size of the text. */
  approximate: boolean;
}

/** A place to mark and to go back to. */
export interface BookPlace extends BookLocator {
  /** Empty for a PDF. */
  cfi: string;
  /** The text on screen; empty for a PDF. */
  quote: string;
}

/** Text the user selected in the book. */
export interface BookSelection {
  /** Null when the book cannot keep a highlight there. */
  place: HighlightPlace | null;
  /** EPUB and TXT: where it ends in the text Rust extracted. */
  end?: BookLocator;
  /** Why there is no place. */
  whyNot?: MessageKey;
  /** Empty when it is too long to copy. */
  text: string;
  /** PDF only: the same with its line breaks, where words are cut. */
  lines?: string;
  /** The sentence around where it starts, cut out of the page when asked. */
  sentence?: () => string;
  /** PDF only: what the file says is printed on its first and last sheets. */
  printed?: PrintedPages;
  /** Where its end is on the app's screen. */
  rect: DOMRect;
  /** All of it that is on the app's screen. */
  area?: DOMRect;
  /** Dragged over or picked with Shift, and already released: the marker mode paints it. */
  markable?: boolean;
  /** One per gesture: true while no other press or key selection came after it. */
  unchanged?: () => boolean;
}

/** A highlight or note on screen. */
export interface ShownAnnotation {
  kind: "highlight" | "note";
  id: string;
  rect: DOMRect;
}

/** A note of the book, shown over the page. */
export interface ShownFootnote extends Footnote {
  /** Where its sign is on the app's screen. */
  rect: DOMRect;
  /** Goes to the note itself. */
  go(): void;
}

/** Where to open a book from a search in the library. See `BookViewControls.show`. */
export interface StartAt {
  hit: SearchHit;
  occurrence: number;
}

/** What the frame (top bar, keyboard, TOC) can ask of a view. */
export interface BookViewControls {
  goLeft(): void;
  goRight(): void;
  /** One step bigger or smaller, for a book with a zoom. */
  zoom?(direction: 1 | -1): void;
  goTo(href: string): void;
  /** Goes to the page typed; false if the book does not have it. */
  goToPage(typed: string): boolean;
  /** A PDF only goes to pages. */
  goToProgress?(progress: number): void;
  goToPlace(place: Omit<BookPlace, "quote">): void;
  /** Where the reader is; null before the first page. */
  place(): BookPlace | null;
  /** Saves the position now, if it was still waiting. Fails if the last save failed. */
  savePosition(): Promise<unknown>;
  /**
   * Goes to a search result and marks it. `occurrence` counts, from 0, the results before
   * it with the same text in the same segment: a PDF result only knows its page.
   */
  show(hit: SearchHit, occurrence: number): void;
  clearMark(): void;
  clearSelection(): void;
  /** Gives the keyboard back to the book. */
  focus(): void;
  /** The highlight on screen after `id`, or the first one; null when there is none. */
  nextHighlight(id: string | null): ShownAnnotation | null;
  /** Goes to a highlight, anywhere in the book, and makes it blink. */
  showHighlight?(highlight: Highlight): void;
  /** Where each place is in the progress bar, from 0 to 1; null when there is no telling. */
  progressOf?(places: BookLocator[]): Promise<(number | null)[]>;
  /** Where a passage is on the page, without going there; null when it is not found. */
  locate?(passage: PassageRequest): Promise<PassagePlace>;
  /** EPUB and TXT: the text on screen, a paragraph a line. */
  pageText?(): string;
  /** PDF: a photo of the page `place` tells, as it is on screen but without the highlights. */
  pagePhoto?(): Promise<Uint8Array>;
  /** What can be read aloud. */
  speech?: SpeechSource;
  /** What can be read one word at a time; a PDF has none. */
  speed?: SpeedSource;
}

/** The contract between the reader frame and the view of each format. */
export interface BookViewProps {
  backend: Backend;
  book: BookSummary;
  t: Messages;
  settings: ReadingSettings;
  onSettings(next: ReadingSettings): void;
  /** The book is on screen. */
  onReady(toc: TocItem[], controls: BookViewControls): void;
  /** The table of contents again, now with the page of each entry. */
  onToc(toc: TocItem[]): void;
  onLocation(location: BookLocation): void;
  onError(key: MessageKey): void;
  /** The user clicked a link that leaves the book. */
  onExternalLink(href: string): void;
  highlights: Highlight[];
  notes: BookNote[];
  /** The saved words to underline, and what a click on one does. */
  vocabulary?: { words: readonly string[]; onWord(word: string, rect: DOMRect): void };
  /** Once the user finishes selecting, and null when nothing is selected anymore. */
  onSelection(selection: BookSelection | null): void;
  /** A link inside the book is about to be followed. */
  onLeaving?(): void;
  /** The user clicked the sign of a note of the book. */
  onFootnote?(note: ShownFootnote): void;
  /** The user moved by hand on the page itself: a click on its sides, the wheel or the keyboard. */
  onMoved?(): void;
  /** Where the pointer is in the window; the frame of the book keeps its events. */
  onPointer?(clientY: number, clientX?: number): void;
  /** A click on the page that found nothing else to do, and the second one of a double click. */
  onPageClick?(kind: "single" | "double"): void;
  /** The bars come and go over the book: its text keeps clear of the places where they show. */
  underBars?: boolean;
  /** Where the view puts its own tools; above the book when there is none. */
  toolbar?: HTMLElement | null;
  /** How tall the scroll bar at the bottom of the book is, for a bar not to cover it. */
  onScrollBar?(height: number): void;
  /** The user started or stopped marking an area of the page. */
  onPicking?(picking: boolean): void;
  /** Hears which text the mouse is on. */
  textWatcher?: TextWatcher;
  /** The language the book is in, to tell its sentences and words apart. */
  textLanguage?: string | null;
  /** The user clicked a highlight or a note. */
  onAnnotation(annotation: ShownAnnotation): void;
  /** The text of a highlight is in another place now. */
  onHighlightMoved(id: string, place: HighlightPlace): void;
  /** The text of a highlight is not in the book anymore. */
  onHighlightLost(id: string): void;
}
