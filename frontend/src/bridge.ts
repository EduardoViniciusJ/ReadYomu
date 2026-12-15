import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { AppSnapshot, Backend, BookSearch } from "./contracts";

/** The only place that talks to Rust. */
export const bridge: Backend & BookSearch = {
  getState: () => invoke("get_state"),
  setUiLanguage: (language) => invoke("set_ui_language", { language }),
  setUiTheme: (theme) => invoke("set_ui_theme", { theme }),
  // TODO(T15): invoke the Rust command. Until it exists, the library is empty.
  listBooks: async () => [],
  // TODO(T15): the reader asks Rust for the book's files and position. Until the
  // commands exist, only the sample books (development) open.
  listBookFiles: () => Promise.reject({ code: "reader_unavailable" }),
  readBookFile: () => Promise.reject({ code: "reader_unavailable" }),
  // TODO(T15): a Rust command that reads a byte range of the book file and checks
  // begin/end against the file size. Until then, only the sample PDF (development) opens.
  readBookRange: () => Promise.reject({ code: "reader_unavailable" }),
  searchBook: (bookId, query, cursor) => invoke("search_book", { bookId, query, cursor }),
  getReadingPosition: async () => null,
  saveReadingPosition: async () => {},
  subscribe: (listener) =>
    getCurrentWindow().listen<AppSnapshot>("app-state-changed", (event) => listener(event.payload)),
};
