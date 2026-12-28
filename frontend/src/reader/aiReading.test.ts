import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiReading, HighlightPlace } from "../contracts";
import { HOLD_MS, MAX_SELECTION_CHARS, SELECTION_DELAY_MS, readerSelection, selectionSpan, useAiPanelEntry, useAiSelection } from "./aiReading";
import type { BookSelection } from "./types";

const epub: HighlightPlace = { segment: 2, offset: 10, anchor: { cfi: "epubcfi(/6/4)" }, quote: "a 😀", prefix: "", suffix: "" };

function backend(overrides: Partial<AiReading> = {}): AiReading {
  return { setReaderSelection: vi.fn(async () => {}), ...overrides };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

const pdfPlace: HighlightPlace = {
  ...epub,
  segment: 3,
  offset: 900,
  anchor: { parts: [{ page: 3, start: 0, end: 4, rects: [{ x: 0.1, y: 0.9, w: 0.2, h: 0.05 }] }] },
};

describe("selectionSpan", () => {
  it("ends a PDF selection at the bottom of its last rectangle, on its last page", () => {
    const rect = (y: number, h: number) => ({ x: 0.1, y, w: 0.2, h });
    const parts = [
      { page: 3, start: 0, end: 4, rects: [rect(0.9, 0.05)] },
      { page: 4, start: 0, end: 4, rects: [rect(0.1, 0.02), rect(0.2, 0.05)] },
    ];
    const pdf = { ...epub, segment: 3, offset: 900, anchor: { parts } };
    expect(selectionSpan(pdf)).toEqual({ start: { segment: 3, offset: 900 }, end: { segment: 4, offset: 250 } });
  });

  it("counts a PDF part without rectangles as its whole page", () => {
    const pdf = { ...epub, segment: 7, offset: 0, anchor: { parts: [{ page: 7, start: 0, end: 1, rects: [] }] } };
    expect(selectionSpan(pdf).end).toEqual({ segment: 7, offset: 1000 });
  });
});

describe("readerSelection", () => {
  it("is null without a selection or without a place", () => {
    expect(readerSelection(null, "epub")).toBeNull();
    const placeless = { place: null, text: "x", rect: new DOMRect() } as BookSelection;
    expect(readerSelection(placeless, "pdf")).toBeNull();
  });

  it("sends the real end of an EPUB or TXT selection and no text: Rust reads it from the book", () => {
    // The quote has collapsed spaces: its size (4) would end the selection too early.
    const selection = { place: epub, end: { segment: 2, offset: 21 }, text: "a 😀", rect: new DOMRect() } as BookSelection;
    const sent = { start: { segment: 2, offset: 10 }, end: { segment: 2, offset: 21 }, text: "", truncated: false, place: epub };
    expect(readerSelection(selection, "epub")).toEqual(sent);
    expect(readerSelection(selection, "txt")).toEqual(sent);
  });

  it("sends nothing for an EPUB selection whose end is not known", () => {
    const selection = { place: epub, text: "a 😀", rect: new DOMRect() } as BookSelection;
    expect(readerSelection(selection, "epub")).toBeNull();
  });

  it("sends the text the window saw only for a PDF", () => {
    const selection = { place: pdfPlace, text: "a 😀", rect: new DOMRect() } as BookSelection;
    expect(readerSelection(selection, "pdf")).toEqual({ ...selectionSpan(pdfPlace), text: "a 😀", truncated: false, place: pdfPlace });
  });

  it("cuts a long PDF text at the limit, between whole characters, and says so", () => {
    const sent = (quote: string) => readerSelection({ place: { ...pdfPlace, quote }, text: quote, rect: new DOMRect() } as BookSelection, "pdf");
    const fits = "x".repeat(MAX_SELECTION_CHARS - 1) + "😀";
    expect(sent(fits)).toMatchObject({ text: fits, truncated: false });
    expect(sent(`${fits}y`)).toMatchObject({ text: fits, truncated: true });
  });
});

describe("useAiSelection", () => {
  it("sends only the last selection, once it settles", () => {
    vi.useFakeTimers();
    const ai = backend();
    const { result } = renderHook(() => useAiSelection(ai, "b1", "pdf"));
    const selection = { place: pdfPlace, text: "", rect: new DOMRect() } as BookSelection;
    act(() => {
      result.current(selection);
      result.current(null);
      result.current(selection);
    });
    expect(ai.setReaderSelection).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(SELECTION_DELAY_MS));
    expect(ai.setReaderSelection).toHaveBeenCalledTimes(1);
    expect(ai.setReaderSelection).toHaveBeenCalledWith("b1", readerSelection(selection, "pdf"));
  });

  it("tells when the selection is gone", () => {
    vi.useFakeTimers();
    const ai = backend();
    const { result } = renderHook(() => useAiSelection(ai, "b1", "epub"));
    act(() => result.current(null));
    act(() => vi.advanceTimersByTime(SELECTION_DELAY_MS));
    expect(ai.setReaderSelection).toHaveBeenCalledWith("b1", null);
  });

  describe("when the user goes to the terminal to type", () => {
    const selection = { place: pdfPlace, text: "", rect: new DOMRect() } as BookSelection;

    const press = (selector: string) => act(() => void document.querySelector(selector)?.dispatchEvent(new Event("pointerdown", { bubbles: true })));

    /** Selects, then goes to a field of the AI panel. The browser drops a PDF's selection on the press, before the focus moves. */
    function goToTerminal(format: "pdf" | "epub", by: "pointer" | "keyboard" = "pointer") {
      vi.useFakeTimers();
      document.body.innerHTML = '<div id="panel-ai"><textarea></textarea><button></button></div><main tabindex="0"></main>';
      const ai = backend();
      const { result } = renderHook(() => useAiSelection(ai, "b1", format));
      act(() => result.current(selection));
      if (by === "pointer") press("textarea");
      else act(() => document.querySelector("textarea")?.focus());
      act(() => result.current(null));
      act(() => document.querySelector("textarea")?.focus());
      act(() => vi.advanceTimersByTime(SELECTION_DELAY_MS));
      return ai;
    }

    it.each(["pointer", "keyboard"] as const)("keeps the selection of a PDF while the user stays there (%s)", (by) => {
      const ai = goToTerminal("pdf", by);
      act(() => document.querySelector("button")?.focus());
      act(() => vi.advanceTimersByTime(SELECTION_DELAY_MS));
      expect(ai.setReaderSelection).toHaveBeenCalledExactlyOnceWith("b1", readerSelection(selection, "pdf"));
    });

    it("forgets it when the user goes back to the book", () => {
      const ai = goToTerminal("pdf");
      press("main");
      act(() => vi.advanceTimersByTime(SELECTION_DELAY_MS));
      expect(ai.setReaderSelection).toHaveBeenLastCalledWith("b1", null);
      act(() => document.querySelector("main")?.focus());
      act(() => vi.advanceTimersByTime(SELECTION_DELAY_MS));
      expect(ai.setReaderSelection).toHaveBeenCalledTimes(2);
    });

    it("forgets a selection dropped by a press in the book, though the terminal still has the focus", () => {
      vi.useFakeTimers();
      document.body.innerHTML = '<div id="panel-ai"><textarea></textarea></div><main></main>';
      const ai = backend();
      const { result } = renderHook(() => useAiSelection(ai, "b1", "pdf"));
      act(() => document.querySelector("textarea")?.focus());
      act(() => result.current(selection));
      press("main");
      act(() => result.current(null));
      act(() => vi.advanceTimersByTime(SELECTION_DELAY_MS));
      expect(ai.setReaderSelection).toHaveBeenLastCalledWith("b1", null);
    });

    it("trusts an EPUB, which is in a frame and keeps its own", () => {
      expect(goToTerminal("epub").setReaderSelection).toHaveBeenLastCalledWith("b1", null);
    });
  });

  describe("when the user asks the AI to explain it", () => {
    const inBook = { place: pdfPlace, text: "", rect: new DOMRect() } as BookSelection;
    const inEpub = { place: epub, end: { segment: 2, offset: 21 }, text: "a", rect: new DOMRect() } as BookSelection;

    function ask(format: "pdf" | "epub") {
      vi.useFakeTimers();
      document.body.innerHTML = '<div id="panel-ai"><textarea></textarea></div><main></main>';
      const ai = backend();
      const { result } = renderHook(() => useAiSelection(ai, "b1", format));
      const selection = format === "pdf" ? inBook : inEpub;
      act(() => result.current(selection));
      act(() => result.current.hold());
      return { ai, tell: result.current, sent: readerSelection(selection, format) };
    }
    const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

    it.each(["pdf", "epub"] as const)("sends it at once and keeps it when the panel opens and the book changes its width (%s)", (format) => {
      const { ai, tell, sent } = ask(format);
      expect(ai.setReaderSelection).toHaveBeenCalledExactlyOnceWith("b1", sent);
      act(() => tell(null));
      pass(HOLD_MS - 1);
      expect(ai.setReaderSelection).toHaveBeenCalledTimes(1);
    });

    it("keeps it when the user goes back to the book while the chat starts", () => {
      const { ai, tell, sent } = ask("pdf");
      act(() => void document.querySelector("main")?.dispatchEvent(new Event("pointerdown", { bubbles: true })));
      act(() => tell(null));
      pass(SELECTION_DELAY_MS);
      expect(ai.setReaderSelection).toHaveBeenCalledExactlyOnceWith("b1", sent);
    });

    it("is the same one when the page of the PDF is laid out with another size", () => {
      const { ai, tell } = ask("pdf");
      const moved = { ...pdfPlace, offset: 901, anchor: { parts: [{ page: 3, start: 0, end: 4, rects: [{ x: 0.1001, y: 0.9009, w: 0.2, h: 0.05 }] }] } };
      act(() => tell({ ...inBook, place: moved }));
      act(() => tell(null));
      pass(SELECTION_DELAY_MS);
      expect(ai.setReaderSelection).toHaveBeenCalledTimes(1);
    });

    it("gives way to the same word in another place of the line of a PDF", () => {
      const { ai, tell } = ask("pdf");
      const other = { ...inBook, place: { ...pdfPlace, anchor: { parts: [{ page: 3, start: 20, end: 24, rects: [{ x: 0.5, y: 0.9, w: 0.2, h: 0.05 }] }] } } };
      act(() => tell(other));
      pass(SELECTION_DELAY_MS);
      expect(ai.setReaderSelection).toHaveBeenLastCalledWith("b1", readerSelection(other, "pdf"));
    });

    it("forgets it later, if nothing is selected by then", () => {
      const { ai, tell } = ask("epub");
      act(() => tell(null));
      pass(HOLD_MS + SELECTION_DELAY_MS);
      expect(ai.setReaderSelection).toHaveBeenLastCalledWith("b1", null);
    });

    it("gives way to another selection", () => {
      const { ai, tell } = ask("epub");
      const other = { ...inEpub, end: { segment: 2, offset: 30 } };
      act(() => tell(other));
      pass(SELECTION_DELAY_MS);
      expect(ai.setReaderSelection).toHaveBeenLastCalledWith("b1", readerSelection(other, "epub"));
      act(() => tell(null));
      pass(SELECTION_DELAY_MS);
      expect(ai.setReaderSelection).toHaveBeenLastCalledWith("b1", null);
    });
  });

  it("is quiet when the app refuses", async () => {
    vi.useFakeTimers();
    const ai = backend({ setReaderSelection: vi.fn(() => Promise.reject({ code: "invalid_value" })) });
    const { result } = renderHook(() => useAiSelection(ai, "b1", "epub"));
    act(() => result.current(null));
    await act(async () => vi.advanceTimersByTime(SELECTION_DELAY_MS));
    expect(ai.setReaderSelection).toHaveBeenCalledTimes(1);
  });
});

describe("useAiPanelEntry", () => {
  it("tells of a press, the focus and a key in the AI panel, and of nothing outside it", () => {
    document.body.innerHTML = '<div id="panel-ai"><textarea></textarea></div><main></main>';
    const entered = vi.fn();
    const { unmount } = renderHook(() => useAiPanelEntry(entered));
    const send = (selector: string) => {
      for (const type of ["pointerdown", "focusin", "keydown"]) document.querySelector(selector)?.dispatchEvent(new Event(type, { bubbles: true }));
    };
    send("main");
    expect(entered).not.toHaveBeenCalled();
    send("textarea");
    expect(entered).toHaveBeenCalledTimes(3);
    unmount();
    send("textarea");
    expect(entered).toHaveBeenCalledTimes(3);
  });
});
