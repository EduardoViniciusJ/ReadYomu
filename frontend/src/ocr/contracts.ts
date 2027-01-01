import type { OcrPage } from "../contracts";

export type OcrState =
  /** The book has no scanned pages. */
  | "none"
  /** It has, and nobody asked to read them. */
  | "unread"
  | "queued"
  | "reading"
  /** The user cancelled. */
  | "stopped"
  /** All that could be read. */
  | "finished"
  | "language_missing"
  | "failed";

/** The reading of the scanned pages of a book. */
export interface OcrStatus {
  bookId: string;
  state: OcrState;
  /** Scanned pages with their text already read. */
  done: number;
  /** Scanned pages of the book. */
  total: number;
  /** Pages that could not be read. */
  failed: number;
  /** The one it is read in or, in `language_missing`, the one of the book, if known. */
  language: string | null;
  /** Another language that would read it, missing accents. */
  standIn: string | null;
  /** Why, in `failed`. */
  code: string | null;
}

/** The text of pages that are pictures, read by the engine of the system, in this computer. */
export interface ScannedPages {
  /**
   * Reads the scanned pages of a book, or goes on after a cancel. Without a `language`, Rust
   * finds out. Refused with `ocr_language_missing`.
   */
  startOcr(bookId: string, language: string | null): Promise<OcrStatus>;
  /** What was read stays. */
  cancelOcr(bookId: string): Promise<OcrStatus>;
  getOcrStatus(bookId: string): Promise<OcrStatus>;
  /** The books being read, the ones that wait and the ones that could not be read. */
  listOcr(): Promise<OcrStatus[]>;
  /** Null for a page with a text of its own, or not read yet. */
  getOcrPage(bookId: string, page: number): Promise<OcrPage | null>;
  /** The settings of the system where languages are installed. Refused with `ocr_settings_not_opened`. */
  openOcrSettings(): Promise<void>;
  /** Each page read and each change of state, of any book, also by a button. */
  subscribeOcr(listener: (status: OcrStatus) => void): Promise<() => void>;
}
