// A book that does not open: the reader says so, closes it, and the app goes on.

import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary } from "../../contracts";
import { SAMPLE_EPUB } from "../../dev/sampleBooks";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { ErrorBoundary } from "../../ErrorBoundary";
import { messages } from "../../i18n";
import { UiScaleContext } from "../uiScale";
import { REST_MS, type TextWatcher } from "../translate/watchText";
import { PREVIEW_DELAY_MS } from "../useHoverPreview";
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

function show(backend: Backend, shown: BookSummary = book, more: { textWatcher?: TextWatcher } = {}) {
  const props = {
    ...more,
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

describe("the letter at another size of the interface", () => {
  it.each([
    [100, 18],
    [150, 12],
  ])("draws it for an interface of %i with %i pixels", async (percent, pixels) => {
    const props = {
      backend: epubBackend(SAMPLE_EPUB),
      book,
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
    const ui = (settings: typeof DEFAULT_READING_SETTINGS) => (
      <UiScaleContext value={percent}>
        <EpubView {...props} settings={settings} />
      </UiScaleContext>
    );
    const view = render(ui(DEFAULT_READING_SETTINGS));
    // jsdom never finishes laying a chapter out; the style sheet goes on before that.
    type Opened = Element & { renderer?: { setStyles: (css: string) => void } };
    const renderer = await waitFor(() => {
      const found = (document.querySelector("foliate-view") as Opened | null)?.renderer;
      expect(found).toBeTruthy();
      return found as NonNullable<Opened["renderer"]>;
    });
    const styles = vi.spyOn(renderer, "setStyles");
    // A new object draws again, as a change in the "Aa" panel does.
    await waitFor(() => {
      view.rerender(ui({ ...DEFAULT_READING_SETTINGS }));
      expect(styles).toHaveBeenCalled();
    });
    expect(styles.mock.calls.at(-1)?.[0]).toContain(`font-size: ${pixels}px !important`);
  });
});

describe("the text under the mouse", () => {
  afterEach(() => vi.useRealTimers());

  it("is told where there is text; on a link, only its preview opens", async () => {
    const rest = vi.fn();
    const textWatcher = { isOn: () => true, isWhole: () => true, rest, out: vi.fn(), stay: vi.fn(), close: vi.fn() };
    show(epubBackend(SAMPLE_EPUB), book, { textWatcher });
    type Opened = Element & { book?: object };
    const view = await waitFor(() => {
      const found = document.querySelector<Opened>("foliate-view");
      expect(found?.book).toBeTruthy();
      return found as Opened;
    });
    // A page as foliate loads it: jsdom never finishes laying one out, nor says what is at a point.
    const doc = document.implementation.createHTMLDocument("page");
    doc.body.innerHTML = '<p id="text">One road.</p><p>See <a id="link" href="two.xhtml">the other</a>.</p>';
    const box = [new DOMRect(0, 0, 50, 20)];
    vi.spyOn(doc, "createRange").mockImplementation(() => Object.assign(document.createRange(), { getClientRects: () => box }));
    let under = "";
    doc.caretRangeFromPoint = () => {
      const range = document.createRange();
      range.setStart(doc.getElementById(under)?.firstChild as Node, 5);
      return range;
    };
    act(() => void view.dispatchEvent(new CustomEvent("load", { detail: { doc, index: 0 } })));
    vi.useFakeTimers();
    const restOn = async (id: string) => {
      under = id;
      for (const name of ["mouseover", "pointermove"]) doc.getElementById(id)?.dispatchEvent(new MouseEvent(name, { bubbles: true, clientX: 5, clientY: 5 }));
      await act(() => vi.advanceTimersByTimeAsync(Math.max(REST_MS, PREVIEW_DELAY_MS)));
    };
    await restOn("link");
    expect(rest).not.toHaveBeenCalled();
    await restOn("text");
    expect(rest).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sentences: ["One road."], word: "road" }));
  });
});
