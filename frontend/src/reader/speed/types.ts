import type { HighlightPlace } from "../../contracts";
import type { SpokenSentence } from "../speech/types";

/** A highlight over a sentence, in UTF-16 units of its text. */
export interface Mark {
  id: string;
  start: number;
  end: number;
}

/** One sentence to show word by word. `index` counts UTF-16 units of `text`. */
export interface SpeedSentence extends SpokenSentence {
  /** The last one of its paragraph. */
  endsBlock: boolean;
  /** The chapter on screen it came from: another one replaced it when they differ. */
  chapter: object;
  /** The word at `index` is on the page the book shows. */
  isOnScreen(index: number): boolean;
  /** What a highlight of the whole sentence keeps; null when the book cannot keep one there. */
  place(): HighlightPlace | null;
  marks(): Mark[];
}

export interface SpeedCursor {
  /** Null at the end of the book. */
  next(): Promise<SpeedSentence | null>;
  /** Removes the mark on the page. */
  clear(): void;
}

/** What a view offers to be read one word at a time. */
export interface SpeedSource {
  /** The user selected text: the reading starts there. */
  hasSelection(): boolean;
  /** Starts at the selection or, without one, at what is on screen. */
  open(): SpeedCursor;
}
