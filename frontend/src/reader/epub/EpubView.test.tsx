// A book that does not open: the reader says so, closes it, and the app goes on.

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary } from "../../contracts";
import { SAMPLE_EPUB } from "../../dev/sampleBooks";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { ErrorBoundary } from "../../ErrorBoundary";
import { messages } from "../../i18n";
import { EpubView } from "./EpubView";
import { stubFoliateDom } from "./fixtures/foliateDom";

const t = messages("pt-BR");
const FIRST_CHAPTER = "OEBPS/one.xhtml";
const book: BookSummary = {
  id: "b1",
  title: "Livro",
  author: null,
  language: "en",
  format: "epub",
  status: "unread",
  progress: 0,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: null,
};

const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
beforeEach(() => {
  stubFoliateDom();
  URL.createObjectURL = () => "blob:test/0";
  URL.revokeObjectURL = () => {};
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  URL.createObjectURL = original.create;
  URL.revokeObjectURL = original.revoke;
});

/** The sample EPUB as the backend delivers it; `read` changes what one file gives. */
function epubBackend(files: Record<string, string>, read?: (path: string) => Promise<ArrayBuffer> | null): Backend {
  const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
  return {
    ...sampleBackend(0),
    listBookFiles: async () => Object.entries(files).map(([path, text]) => ({ path, size: text.length })),
    readBookFile: async (_id, path) => (await read?.(path)) ?? bytes(files[path] ?? ""),
  };
}

function show(backend: Backend, shown: BookSummary = book) {
  const props = {
    backend,
    book: shown,
    t,
    settings: DEFAULT_READING_SETTINGS,
    onSettings: vi.fn(),
    onReady: vi.fn(),
    onToc: vi.fn(),
    onLocation: vi.fn(),
    onError: vi.fn(),
    onExternalLink: vi.fn(),
    highlights: [],
    notes: [],
    onSelection: vi.fn(),
    onAnnotation: vi.fn(),
    onHighlightMoved: vi.fn(),
    onHighlightLost: vi.fn(),
  };
  const ui = (open: boolean) => <ErrorBoundary>{open ? <EpubView {...props} /> : <p>biblioteca</p>}</ErrorBoundary>;
  const view = render(ui(true));
  return { ...props, leave: () => view.rerender(ui(false)) };
}

function expectLibrary() {
  expect(screen.queryByText(t.crashTitle)).toBeNull();
  expect(screen.getByText("biblioteca")).toBeTruthy();
}

const { [FIRST_CHAPTER]: _, ...BROKEN } = SAMPLE_EPUB;
/** A saved position inside the first chapter. */
const SAVED = { cfi: "epubcfi(/6/2!/4/2/1:0)", progress: 0.1, segment: 0, offset: 0 };

/** Until the view says how the opening went, whichever way. */
const settled = ({ onReady, onError }: ReturnType<typeof show>) =>
  waitFor(() => expect(onReady.mock.calls.length + onError.mock.calls.length).toBeGreaterThan(0));

describe("a book that does not open", () => {
  it("says so, and goes back to the library, when the saved place is in a missing chapter", async () => {
    const shown = show({ ...epubBackend(BROKEN), getReadingPosition: async () => SAVED });
    await waitFor(() => expect(shown.onError).toHaveBeenCalledWith("errorBookNotOpened"));
    shown.leave();
    expectLibrary();
  });

  it("says so when an EPUB never read has its first chapter missing", async () => {
    const shown = show(epubBackend(BROKEN));
    await settled(shown);
    expect(shown.onError).toHaveBeenCalledWith("errorBookNotOpened");
  });

  it("goes back to the library after an EPUB never read with its first chapter missing", async () => {
    const shown = show(epubBackend(BROKEN));
    await settled(shown);
    shown.leave();
    expectLibrary();
  });

  it("goes back to the library while the EPUB is still opening", async () => {
    const asked = vi.fn();
    const never = (path: string) => (path === FIRST_CHAPTER ? (asked(), new Promise<ArrayBuffer>(() => {})) : null);
    const { leave } = show(epubBackend(SAMPLE_EPUB, never));
    await waitFor(() => expect(asked).toHaveBeenCalled());
    leave();
    expectLibrary();
  });

  it("goes back to the library after a TXT whose text could not be read", async () => {
    const backend = { ...sampleBackend(0), readBookFile: () => Promise.reject({ code: "reader_unavailable" }) };
    const { onError, leave } = show(backend, { ...book, format: "txt" });
    await waitFor(() => expect(onError).toHaveBeenCalled());
    leave();
    expectLibrary();
  });

  it("goes back to the library after a TXT whose first part could not be shown", async () => {
    URL.createObjectURL = () => {
      throw new Error("no room");
    };
    const shown = show(epubBackend({ "": "One.\n\nTwo." }), { ...book, format: "txt" });
    await settled(shown);
    shown.leave();
    expectLibrary();
  });
});
