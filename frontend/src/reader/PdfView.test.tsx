import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary, OcrPage, ReadingStep } from "../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../dev/sampleBackend";
import { messages } from "../i18n";
import type { OcrStatus } from "../ocr/contracts";
import type { OpenPdf } from "./pdf/engine";
import { PdfView } from "./PdfView";
import { bookmarksOn } from "./useBookmarks";

// The real pdf.js stays out of jsdom: the view gets a three-page fake.
const openPdf = vi.hoisted(() => ({ current: null as OpenPdf | null }));
vi.mock("./pdf/pdfjs", () => ({ openPdf: (...args: Parameters<OpenPdf>) => openPdf.current?.(...args) }));

const t = messages("en");
const book: BookSummary = {
  id: "b1",
  title: "Atlas",
  author: null,
  language: "en",
  format: "pdf",
  status: "reading",
  progress: 0,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: null,
};

const NO_ANNOTATIONS = {
  highlights: [],
  notes: [],
  onSelection: vi.fn(),
  onAnnotation: vi.fn(),
  onHighlightMoved: vi.fn(),
  onHighlightLost: vi.fn(),
};

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  openPdf.current = () => ({
    promise: Promise.resolve({
      pageCount: 4,
      page: async () => ({
        size: { width: 600, height: 800 },
        draw: () => ({ done: Promise.resolve(), cancel: () => {} }),
        links: async () => [],
        release: () => {},
      }),
    }),
    destroy: async () => {},
  });
});

afterEach(cleanup);

function show(backend: Backend) {
  const props = { settings: DEFAULT_READING_SETTINGS, onSettings: vi.fn(), onReady: vi.fn(), onToc: vi.fn(), onLocation: vi.fn(), onError: vi.fn(), onExternalLink: vi.fn(), ...NO_ANNOTATIONS };
  render(<PdfView backend={backend} book={book} t={t} {...props} />);
  return props;
}

const on = (current: string) => expect.objectContaining({ page: { current, last: "4", approximate: false } });

describe("PdfView", () => {
  it("opens at the saved page and saves where the reader is", async () => {
    const backend = sampleBackend(0);
    await backend.saveReadingPosition(book.id, {
      cfi: "",
      progress: 0.5,
      segment: 2,
      offset: 0,
      visibleEnd: { segment: 2, offset: 700 },
      arrivedBy: "reading",
    });
    const save = vi.spyOn(backend, "saveReadingPosition");
    const { onReady, onLocation } = show(backend);
    await waitFor(() => expect(onReady).toHaveBeenCalledWith([], expect.any(Object)));
    expect(onLocation).toHaveBeenCalledWith(expect.objectContaining({ progress: 0.5, chapter: null, tocHref: null }));
    // 600 px of screen: the gap above the page and 588 of its 800 px.
    expect(save).toHaveBeenCalledWith(book.id, {
      cfi: "",
      progress: 0.5,
      segment: 2,
      offset: 0,
      visibleEnd: { segment: 2, offset: 735 },
      arrivedBy: "reading",
    } satisfies ReadingStep);
  });

  it("shows the pages as they were left in this book, and saves a change", async () => {
    const backend = sampleBackend(0);
    const kept = { cropMargins: false, splitPages: false, turn: 90 as const, pageTurns: [], content: null };
    await backend.setPdfView(book.id, kept);
    const set = vi.spyOn(backend, "setPdfView");
    const { onReady, onError } = show(backend);
    await waitFor(() => expect(onReady).toHaveBeenCalled());
    expect(document.querySelector<HTMLElement>("[data-sheet]")?.dataset.sheet).toBe("90");
    fireEvent.click(screen.getByRole("button", { name: t.arrangePages }));
    fireEvent.click(screen.getByRole("button", { name: `${t.turnAllPages} ${t.turnLeft}` }));
    expect(set).toHaveBeenCalledExactlyOnceWith(book.id, { ...kept, turn: 0 });
    set.mockRejectedValueOnce({ code: "invalid_pdf_view" });
    fireEvent.click(screen.getByLabelText(t.splitPages));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("errorInvalidPdfView"));
  });

  it("opens in the half of the sheet it was left in, and marks and saves that half", async () => {
    const wide = { width: 1200, height: 800 };
    const opened = openPdf.current?.(async () => ({ size: 0, bytes: new Uint8Array() }), () => {});
    const document = await opened?.promise;
    const page = async (index: number) => ({ ...(await document!.page(index)), size: wide });
    openPdf.current = () => ({ promise: Promise.resolve({ ...document!, page }), destroy: async () => {} });
    const backend = sampleBackend(0);
    await backend.setPdfView(book.id, { cropMargins: false, splitPages: true, turn: 0, pageTurns: [], content: null });
    const place = { cfi: "", progress: 0.4, segment: 1, offset: 200, x: 750 };
    await backend.saveReadingPosition(book.id, { ...place, visibleEnd: { segment: 1, offset: 1000 }, arrivedBy: "reading" });
    const save = vi.spyOn(backend, "saveReadingPosition");
    const { onReady, onLocation } = show(backend);
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save).toHaveBeenLastCalledWith(book.id, expect.objectContaining({ segment: 1, offset: 200, x: 750, progress: 0.4 }));
    expect(onReady.mock.calls[0]?.[1].place()).toEqual({ cfi: "", quote: "", segment: 1, offset: 200, x: 750 });
    const { visible } = onLocation.mock.lastCall?.[0];
    const bookmark = (x: number) => ({ id: String(x), segment: 1, offset: 200, x, cfi: "", quote: "", label: null, createdAt: 0 });
    expect(bookmarksOn([bookmark(250), bookmark(750)], visible).map(({ id }) => id)).toEqual(["750"]);
  });

  it("turns the page with the frame's arrows", async () => {
    const { onReady, onLocation } = show(sampleBackend(0));
    await waitFor(() => expect(onReady).toHaveBeenCalled());
    const controls = onReady.mock.calls[0]?.[1];
    controls.goRight();
    await waitFor(() => expect(onLocation).toHaveBeenLastCalledWith(on("2")));
    controls.goLeft();
    await waitFor(() => expect(onLocation).toHaveBeenLastCalledWith(on("1")));
  });

  it("goes to a page from 1 to the last, and refuses any other", async () => {
    const { onReady, onLocation } = show(sampleBackend(0));
    await waitFor(() => expect(onReady).toHaveBeenCalled());
    const controls = onReady.mock.calls[0]?.[1];
    expect(controls.goToPage("4")).toBe(true);
    await waitFor(() => expect(onLocation).toHaveBeenLastCalledWith(on("4")));
    for (const typed of ["0", "5", "x", ""]) expect(controls.goToPage(typed)).toBe(false);
    expect(onLocation).toHaveBeenLastCalledWith(on("4"));
  });

  it("reads the book through the backend, in pieces", async () => {
    const backend = sampleBackend(0);
    const read = vi.spyOn(backend, "readBookRange").mockResolvedValue({ size: 10, bytes: new Uint8Array(10) });
    openPdf.current = (readBytes) => ({ promise: readBytes(0, 10).then(() => new Promise(() => {})), destroy: async () => {} });
    show(backend);
    await waitFor(() => expect(read).toHaveBeenCalledWith(book.id, 0, 10));
  });

  it("explains why the book did not open", async () => {
    openPdf.current = () => ({ promise: Promise.reject({ code: "reader_unavailable" }), destroy: async () => {} });
    const first = show(sampleBackend(0));
    await waitFor(() => expect(first.onError).toHaveBeenCalledWith("errorReaderUnavailable"));
    cleanup();
    openPdf.current = () => ({ promise: Promise.reject(new Error("bad xref")), destroy: async () => {} });
    const second = show(sampleBackend(0));
    await waitFor(() => expect(second.onError).toHaveBeenCalledWith("errorBookNotOpened"));
  });

  it("closes a book that did not open without breaking", async () => {
    const destroy = vi.fn(async () => {});
    openPdf.current = () => ({ promise: Promise.reject(new Error("bad xref")), destroy });
    const { onError } = show(sampleBackend(0));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("errorBookNotOpened"));
    expect(() => cleanup()).not.toThrow();
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("lists the PDF's own contents with their real pages, and marks the one on screen", async () => {
    const outline = [
      { label: "Cover", place: { page: 0, offset: 0 }, items: [] },
      { label: "Maps", place: { page: 1, offset: 500 }, items: [{ label: "Rivers", place: { page: 2, offset: 0 }, items: [] }] },
      { label: "Broken", place: null, items: [] },
    ];
    const opened = openPdf.current?.(async () => ({ size: 0, bytes: new Uint8Array() }), () => {});
    const document = await opened?.promise;
    openPdf.current = () => ({ promise: Promise.resolve({ ...document!, outline: async () => outline }), destroy: async () => {} });
    const { onReady, onToc, onLocation } = show(sampleBackend(0));
    await waitFor(() =>
      expect(onToc).toHaveBeenCalledWith([
        { label: "Cover", href: "0:0", page: "1", start: 0, subitems: undefined },
        { label: "Maps", href: "1:500", page: "2", start: 0.375, subitems: [{ label: "Rivers", href: "2:0", page: "3", start: 0.5, subitems: undefined }] },
        { label: "Broken", href: "", page: null, subitems: undefined },
      ]),
    );
    expect(onLocation).toHaveBeenLastCalledWith(expect.objectContaining({ chapter: "Cover", tocHref: "0:0" }));
    const controls = onReady.mock.calls[0]?.[1];
    controls.goTo("2:0");
    await waitFor(() => expect(onLocation).toHaveBeenLastCalledWith(expect.objectContaining({ chapter: "Rivers", tocHref: "2:0", page: { current: "3", last: "4", approximate: false } })));
    // Page 2 starts before "Maps", halfway down it.
    controls.goTo("1:0");
    await waitFor(() => expect(onLocation).toHaveBeenLastCalledWith(expect.objectContaining({ chapter: "Cover", page: { current: "2", last: "4", approximate: false } })));
    controls.goTo("");
    controls.goTo("x:y");
  });

  it("has the chapters on the scale of the footer, also once the sheets are split", async () => {
    const outline = [
      { label: "Left", place: { page: 1, offset: 500 }, items: [] },
      { label: "After", place: { page: 2, offset: 0 }, items: [] },
    ];
    const opened = openPdf.current?.(async () => ({ size: 0, bytes: new Uint8Array() }), () => {});
    const document = await opened?.promise;
    const page = async (index: number) => ({ ...(await document!.page(index)), size: { width: 1200, height: 800 } });
    openPdf.current = () => ({ promise: Promise.resolve({ ...document!, page, outline: async () => outline }), destroy: async () => {} });
    const { onReady, onToc, onLocation } = show(sampleBackend(0));
    const starts = () => onToc.mock.lastCall?.[0].map(({ start }: { start: number }) => start);
    await waitFor(() => expect(starts()).toEqual([0.375, 0.5]));
    fireEvent.click(screen.getByRole("button", { name: t.arrangePages }));
    fireEvent.click(screen.getByLabelText(t.splitPages));
    // Halfway down the left page is a quarter of the sheet.
    await waitFor(() => expect(starts()).toEqual([0.3125, 0.5]));
    const controls = onReady.mock.calls[0]?.[1];
    controls.goTo("1:500");
    await waitFor(() => expect(onLocation).toHaveBeenLastCalledWith(expect.objectContaining({ progress: 0.3125, chapter: "Left", chapterEnd: 0.5 })));
    // The right page is after it, though higher up.
    controls.goToPlace({ segment: 1, offset: 100, cfi: "", x: 750 });
    await waitFor(() => expect(onLocation).toHaveBeenLastCalledWith(expect.objectContaining({ progress: 0.3875, chapter: "Left", chapterEnd: 0.5 })));
  });

  it("goes to the right page of a split sheet from the contents", async () => {
    const outline = [
      { label: "Left", place: { page: 1, offset: 100, x: 100 }, items: [] },
      { label: "Right", place: { page: 1, offset: 100, x: 700 }, items: [] },
    ];
    const opened = openPdf.current?.(async () => ({ size: 0, bytes: new Uint8Array() }), () => {});
    const document = await opened?.promise;
    const page = async (index: number) => ({ ...(await document!.page(index)), size: { width: 1200, height: 800 } });
    openPdf.current = () => ({ promise: Promise.resolve({ ...document!, page, outline: async () => outline }), destroy: async () => {} });
    const backend = sampleBackend(0);
    await backend.setPdfView("b1", { cropMargins: false, splitPages: true, turn: 0, pageTurns: [], content: null });
    const { onReady, onToc, onLocation } = show(backend);
    await waitFor(() => expect(onToc.mock.lastCall?.[0]).toHaveLength(2));
    const [, right] = onToc.mock.lastCall?.[0] ?? [];
    onReady.mock.calls[0]?.[1].goTo(right.href);
    await waitFor(() => expect(onLocation.mock.lastCall?.[0]).toMatchObject({ chapter: "Right", tocHref: right.href }));
    expect(onLocation.mock.lastCall?.[0].visible.start.x).toBe(750);
  });

  // At the very top of the screen, a rounded pixel made the view scroll it down a third,
  // and the footer showed the pages before the highlight's.
  it("lands a little above a highlight jumped to, never before its page", async () => {
    const { onReady, onLocation } = show(sampleBackend(0));
    await waitFor(() => expect(onReady).toHaveBeenCalled());
    const controls = onReady.mock.calls[0]?.[1];
    const startsAt = (segment: number, offset: number) =>
      waitFor(() => expect(onLocation).toHaveBeenLastCalledWith(expect.objectContaining({ visible: expect.objectContaining({ start: { segment, offset } }) })));
    controls.showHighlight({ id: "h", segment: 2, offset: 250 });
    await startsAt(2, 220);
    controls.showHighlight({ id: "h", segment: 1, offset: 10 });
    await startsAt(1, 0);
  });

  it("has an empty contents when the PDF has none or it cannot be read", async () => {
    const opened = openPdf.current?.(async () => ({ size: 0, bytes: new Uint8Array() }), () => {});
    const document = await opened?.promise;
    openPdf.current = () => ({ promise: Promise.resolve({ ...document!, outline: () => Promise.reject(new Error("bad")) }), destroy: async () => {} });
    const { onToc } = show(sampleBackend(0));
    await waitFor(() => expect(onToc).toHaveBeenCalledWith([]));
  });
});

describe("a scanned page", () => {
  const STATUS: OcrStatus = { bookId: "b1", state: "reading", done: 0, total: 4, failed: 0, language: "en", standIn: null, code: null };
  const PAGE: OcrPage = { width: 10, height: 10, angle: 0, lines: [] };

  /** The fake writes in the text layer what the reader of scanned pages gives. */
  async function open(pages: Record<number, string>) {
    const read: number[] = [];
    let emit = (_: OcrStatus) => {};
    openPdf.current = (_read, _onError, readOcr) => ({
      promise: Promise.resolve({
        pageCount: 1,
        page: async (index) => ({
          size: { width: 600, height: 800 },
          draw: (_scale, _canvas, text) => ({
            done: (async () => {
              if (!text) return;
              read.push(index);
              const found = await readOcr?.(index);
              text.toggleAttribute("data-ocr", !!found);
              text.textContent = found ? (pages[index] ?? "") : "";
            })(),
            cancel: () => {},
          }),
          links: async () => [],
          release: () => {},
        }),
      }),
      destroy: async () => {},
    });
    const backend: Backend = {
      ...sampleBackend(0),
      getOcrStatus: async () => STATUS,
      getOcrPage: async (_id, page) => (page in pages ? PAGE : null),
      subscribeOcr: async (listener) => {
        emit = listener;
        return () => {};
      },
    };
    show(backend);
    await waitFor(() => expect(read.length).toBeGreaterThan(0));
    return { read, emit: (next: Partial<OcrStatus>) => act(async () => emit({ ...STATUS, ...next })) };
  }
  const layer = () => document.querySelector("[data-text-layer]")?.textContent;

  it("gets its text as soon as it is read, without opening the book again", async () => {
    const pages: Record<number, string> = {};
    const { emit } = await open(pages);
    expect(layer()).toBe("");
    pages[0] = "uma noite";
    await emit({ done: 1 });
    await waitFor(() => expect(layer()).toBe("uma noite"));
  });

  it("is not written again for each page of the others, only at the end", async () => {
    const pages: Record<number, string> = { 0: "uma noite" };
    const { read, emit } = await open(pages);
    await waitFor(() => expect(layer()).toBe("uma noite"));
    const before = read.length;
    await emit({ done: 2 });
    await emit({ done: 3 });
    expect(read).toHaveLength(before);
    pages[0] = "one night";
    await emit({ state: "finished", done: 4 });
    await waitFor(() => expect(layer()).toBe("one night"));
  });
});
