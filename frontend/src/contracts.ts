// Mirrors the types the Rust side sends (crates/domain and backend/src/ipc.rs).

export type UiLanguage = "pt-BR" | "en";
export type UiTheme = "dark" | "light";

export interface AppSnapshot {
  revision: number;
  uiLanguage: UiLanguage;
  uiTheme: UiTheme;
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
}

/** A file inside a book: for an EPUB, an entry of the ZIP. */
export interface BookFile {
  path: string;
  /** Bytes, uncompressed. */
  size: number;
}

/** Where the reader stopped. TODO(T15): add `segment` and `offset` (T08) when Rust stores positions. */
export interface ReadingPosition {
  /** EPUB CFI; for a TXT, the CFI of the book the reader builds from it. */
  cfi: string;
  /** From 0 to 1. */
  progress: number;
}

/** What a rejected command carries. `code` is stable; never show it raw. */
export interface CommandError {
  code: string;
  details?: unknown;
}

/** Everything the interface can ask of the app. Tests inject a fake one. */
export interface Backend {
  getState(): Promise<AppSnapshot>;
  setUiLanguage(language: UiLanguage): Promise<AppSnapshot>;
  setUiTheme(theme: UiTheme): Promise<AppSnapshot>;
  listBooks(): Promise<BookSummary[]>;
  /** Files inside the book; empty for a PDF or a TXT, which are a single file. */
  listBookFiles(bookId: string): Promise<BookFile[]>;
  /** One file inside the book, or the whole book when `path` is empty. Never a path on disk. */
  readBookFile(bookId: string, path: string): Promise<ArrayBuffer>;
  getReadingPosition(bookId: string): Promise<ReadingPosition | null>;
  saveReadingPosition(bookId: string, position: ReadingPosition): Promise<void>;
  /** Calls `listener` on every state change; resolves to the unsubscribe function. */
  subscribe(listener: (snapshot: AppSnapshot) => void): Promise<() => void>;
}
