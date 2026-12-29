// The colors of the lines follow the text when its lines break somewhere else.
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BookSummary } from "../../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { SAMPLE_EPUB } from "../../dev/sampleBooks";
import { messages } from "../../i18n";
import { EpubView } from "./EpubView";
import { stubFoliateDom } from "./fixtures/foliateDom";
import { breakLinesAt, FakeHighlight, useFakePage } from "./lines/fakePage";
import { forgetLines } from "./lines/lineCount";

useFakePage();
beforeEach(() => {
  stubFoliateDom();
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:test/0", revokeObjectURL: () => {} }));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (document as { fonts?: unknown }).fonts;
});

const book: BookSummary = { id: "b1", title: "Livro", author: null, language: "en", format: "epub", status: "unread", progress: 0, lastOpenedAt: null, importedAt: 0, pageCount: null };
type Opened = HTMLElement & { renderer?: { getContents: () => unknown[]; setStyles: (css: string) => void } };

/** The view with a chapter of ours on screen: jsdom never finishes laying one out. */
async function open() {
  const highlights = new Map<string, FakeHighlight>();
  Object.assign(window, { CSS: { highlights }, Highlight: FakeHighlight });
  const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
  const backend = {
    ...sampleBackend(0),
    listBookFiles: async () => Object.entries(SAMPLE_EPUB).map(([path, text]) => ({ path, size: text.length })),
    readBookFile: async (_id: string, path: string) => bytes((SAMPLE_EPUB as Record<string, string>)[path] ?? ""),
  };
  const noop = vi.fn();
  const none = { onSettings: noop, onReady: noop, onToc: noop, onLocation: noop, onError: noop, onExternalLink: noop, onSelection: noop, onAnnotation: noop, onHighlightMoved: noop, onHighlightLost: noop };
  const ui = (fontSize: number) => (
    <EpubView {...none} backend={backend} book={book} t={messages("en")} settings={{ ...DEFAULT_READING_SETTINGS, lineMode: "three", fontSize }} highlights={[]} notes={[]} />
  );
  const shown = render(ui(18));
  const view = await waitFor(() => {
    const found = document.querySelector<Opened>("foliate-view");
    expect(found?.renderer).toBeTruthy();
    return found as Opened;
  });
  const chapter = document.createElement("section");
  chapter.innerHTML = `<p>${"a".repeat(30)}</p><p id="next">next</p>`;
  document.body.append(chapter);
  forgetLines(document);
  const { renderer } = view;
  if (renderer) renderer.getContents = () => [{ doc: document, index: 0, overlayer: null }];
  const range = document.createRange();
  range.selectNodeContents(document.body);
  act(() => void view.dispatchEvent(new CustomEvent("relocate", { detail: { fraction: 0, cfi: "", range } })));
  const colorOfNext = () => [...highlights].find(([, ranges]) => [...ranges].some((painted) => painted.toString() === "next"))?.[0];
  return { view, colorOfNext, resize: (size: number) => shown.rerender(ui(size)) };
}

const fontsArriving = () => {
  let arrive = () => {};
  const ready = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  Object.defineProperty(document, "fonts", { value: { ready }, configurable: true });
  return () => act(async () => arrive());
};

it("counts the lines again when the letter changes, at once and when its font arrives", async () => {
  const { colorOfNext, resize } = await open();
  expect(colorOfNext()).toBe("line-three-2");
  const arrive = fontsArriving();
  breakLinesAt(12);
  resize(24);
  expect(colorOfNext()).toBe("line-three-0");
  // The font has narrower letters, and the page keeps its size.
  breakLinesAt(40);
  await arrive();
  expect(colorOfNext()).toBe("line-three-1");
});

it("counts the lines again when the fonts of a chapter arrive after it", async () => {
  const { view, colorOfNext } = await open();
  const arrive = fontsArriving();
  act(() => void view.dispatchEvent(new CustomEvent("load", { detail: { doc: document, index: 0 } })));
  breakLinesAt(12);
  await arrive();
  expect(colorOfNext()).toBe("line-three-0");
});
