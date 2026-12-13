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
  /** Calls `listener` on every state change; resolves to the unsubscribe function. */
  subscribe(listener: (snapshot: AppSnapshot) => void): Promise<() => void>;
}
