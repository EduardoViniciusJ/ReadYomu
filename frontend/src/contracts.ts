// Mirrors the types the Rust side sends (crates/domain and backend/src/ipc.rs).

export type UiLanguage = "pt-BR" | "en";
export type UiTheme = "dark" | "light";

export type ReadingFont = "serif" | "sans";
export type PageTheme = "light" | "sepia" | "dark";

/** Rust refuses values out of these limits with `invalid_reading_settings`. The zoom is for PDFs; the rest, for EPUB and TXT. */
export interface ReadingSettings {
  font: ReadingFont;
  /** CSS pixels, 14 to 32. */
  fontSize: number;
  /** Percent of the font size, 120 to 220. */
  lineSpacing: number;
  /** CSS pixels, 480 to 960. */
  columnWidth: number;
  pageTheme: PageTheme;
  /** Percent, 50 to 400. */
  pdfZoom: number;
}

export interface AppSnapshot {
  revision: number;
  uiLanguage: UiLanguage;
  uiTheme: UiTheme;
  readingSettings: ReadingSettings;
}

export type BookFormat = "epub" | "pdf" | "txt";
export type BookStatus = "unread" | "reading" | "finished";

export interface BookSummary {
  id: string;
  title: string;
  author: string | null;
  /** BCP 47 tag, such as `en` or `pt-BR`. */
  language: string | null;
  format: BookFormat;
  status: BookStatus;
  /** From 0 to 1. */
  progress: number;
  /** Milliseconds, UTC. */
  lastOpenedAt: number | null;
  /** Milliseconds, UTC. */
  importedAt: number;
  /** PDF only. */
  pageCount: number | null;
}

/** A file inside a book: for an EPUB, an entry of the ZIP. */
export interface BookFile {
  path: string;
  /** Bytes, uncompressed. */
  size: number;
}

/** Where the reader stopped. */
export interface ReadingPosition {
  /** EPUB CFI; for a TXT, the CFI of the book the reader builds from it. Empty for a PDF. */
  cfi: string;
  /** From 0 to 1. */
  progress: number;
  /** PDF only, for now (T08): the page, counted from 0. */
  segment?: number;
  /** PDF only, for now (T08): how far down the page, from 0 to 1000. */
  offset?: number;
}

/** Part of a book file, read in pieces so a large PDF does not load whole. */
export interface ByteRange {
  /** Size of the whole file, in bytes. */
  size: number;
  /** Bytes from `begin` up to `end`, fewer at the end of the file. */
  bytes: Uint8Array;
}

/** A point in a book (T08): an EPUB chapter or a PDF page, then a UTF-16 unit of its text (EPUB, TXT) or 0, the top of the page (PDF). */
export interface BookLocator {
  segment: number;
  offset: number;
}

/** One place where the query was found. The snippet is plain text: the screen marks `match`. */
export interface SearchHit {
  locator: BookLocator;
  snippet: { before: string; match: string; after: string };
}

export interface SearchPage {
  hits: SearchHit[];
  /** Opaque; pass it back to get the next page. `null` on the last page. */
  nextCursor: string | null;
}

export type ImportStatus = "queued" | "reading" | "imported" | "already_there" | "restored" | "failed";

/** One step of one file being imported. */
export interface ImportProgress {
  /** What `importFiles` returned for the file. */
  ticket: number;
  fileName: string;
  status: ImportStatus;
  bookId: string | null;
  /** Why it failed. */
  code: string | null;
  /** Files still waiting in the queue. */
  pending: number;
}

/** Files dragged over the window. */
export type DropEvent = { type: "over" } | { type: "leave" } | { type: "drop"; paths: string[] };

/** What a rejected command carries. `code` is stable; never show it raw. */
export interface CommandError {
  code: string;
  details?: unknown;
}

/** Search inside one book. TODO(T19): join `Backend` when the search screen exists. */
export interface BookSearch {
  /** Refused with `search_query_empty`, `search_query_too_long`, `invalid_cursor` or `not_found`. */
  searchBook(bookId: string, query: string, cursor: string | null): Promise<SearchPage>;
}

/** Everything the interface can ask of the app. Tests inject a fake one. */
export interface Backend {
  getState(): Promise<AppSnapshot>;
  setUiLanguage(language: UiLanguage): Promise<AppSnapshot>;
  setUiTheme(theme: UiTheme): Promise<AppSnapshot>;
  setReadingSettings(settings: ReadingSettings): Promise<AppSnapshot>;
  listBooks(): Promise<BookSummary[]>;
  /** Marks the book as opened now. */
  openBook(bookId: string): Promise<BookSummary>;
  /** Deletes the library's copy of the book, never the user's own file. */
  removeBook(bookId: string, keepNotes: boolean): Promise<void>;
  /** The system dialog; empty when the user gives up. `filterName` names the book files in it. */
  chooseFiles(filterName: string): Promise<string[]>;
  /** Queues the files and returns one ticket per file. The rest comes through `subscribeImports`. */
  importFiles(paths: string[]): Promise<number[]>;
  subscribeImports(listener: (progress: ImportProgress) => void): Promise<() => void>;
  subscribeDrops(listener: (event: DropEvent) => void): Promise<() => void>;
  /** Files inside the book; empty for a PDF or a TXT, which are a single file. */
  listBookFiles(bookId: string): Promise<BookFile[]>;
  /** One file inside the book, or the whole book when `path` is empty. Never a path on disk. */
  readBookFile(bookId: string, path: string): Promise<ArrayBuffer>;
  /** Bytes `[begin, end)` of a single-file book (the PDF view reads this way). */
  readBookRange(bookId: string, begin: number, end: number): Promise<ByteRange>;
  getReadingPosition(bookId: string): Promise<ReadingPosition | null>;
  saveReadingPosition(bookId: string, position: ReadingPosition): Promise<void>;
  /** Calls `listener` on every state change; resolves to the unsubscribe function. */
  subscribe(listener: (snapshot: AppSnapshot) => void): Promise<() => void>;
}
