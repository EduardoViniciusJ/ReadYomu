import type { Backend, BookSummary, ReadingSettings, SearchHit } from "../contracts";
import type { MessageKey, Messages } from "../i18n";

/** One entry of the table of contents. `href` is whatever the view understands. */
export interface TocItem {
  label: string;
  href: string;
  subitems?: TocItem[];
}

/** Where the reader is now, as the view reports it. */
export interface BookLocation {
  /** From 0 to 1. */
  progress: number;
  /** Label of the current chapter, if the book has one. */
  chapter: string | null;
  /** `href` of the current TOC entry, to highlight it. */
  tocHref: string | null;
}

/** What the frame (top bar, keyboard, TOC) can ask of a view. */
export interface BookViewControls {
  goLeft(): void;
  goRight(): void;
  goTo(href: string): void;
  /**
   * Goes to a search result and marks it. `occurrence` counts, from 0, the results before
   * it with the same text in the same segment: a PDF result only knows its page.
   */
  show(hit: SearchHit, occurrence: number): void;
  clearMark(): void;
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
  onLocation(location: BookLocation): void;
  onError(key: MessageKey): void;
}
