import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiReading, BookSummary, HighlightPlace } from "../contracts";
import { SELECTION_DELAY_MS, readerSelection, selectionSpan, useAiSelection, useNoSpoiler } from "./aiReading";
import type { BookSelection } from "./types";

const epub: HighlightPlace = { segment: 2, offset: 10, anchor: { cfi: "epubcfi(/6/4)" }, quote: "a 😀", prefix: "", suffix: "" };

function backend(overrides: Partial<AiReading> = {}): AiReading {
  return { setNoSpoiler: vi.fn(async () => {}), setReaderSelection: vi.fn(async () => {}), ...overrides };
}

afterEach(() => vi.useRealTimers());

describe("selectionSpan", () => {
  it("ends an EPUB selection after its text, in UTF-16 units", () => {
    expect(selectionSpan(epub)).toEqual({ start: { segment: 2, offset: 10 }, end: { segment: 2, offset: 14 } });
  });

  it("uses the units of a TXT anchor", () => {
    const txt = { ...epub, segment: 0, offset: 5, anchor: { cfi: "x", start: 5, end: 9 } };
    expect(selectionSpan(txt)).toEqual({ start: { segment: 0, offset: 5 }, end: { segment: 0, offset: 9 } });
  });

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
    expect(readerSelection(null)).toBeNull();
    const placeless = { place: null, text: "x", rect: new DOMRect() } as BookSelection;
    expect(readerSelection(placeless)).toBeNull();
  });

  it("sends the places and the text the window saw", () => {
    const selection = { place: epub, text: "a 😀", rect: new DOMRect() } as BookSelection;
    expect(readerSelection(selection)).toEqual({ ...selectionSpan(epub), text: "a 😀" });
  });
});

describe("useAiSelection", () => {
  it("sends only the last selection, once it settles", () => {
    vi.useFakeTimers();
    const ai = backend();
    const { result } = renderHook(() => useAiSelection(ai, "b1"));
    const selection = { place: epub, text: "", rect: new DOMRect() } as BookSelection;
    act(() => {
      result.current(selection);
      result.current(null);
      result.current(selection);
    });
    expect(ai.setReaderSelection).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(SELECTION_DELAY_MS));
    expect(ai.setReaderSelection).toHaveBeenCalledTimes(1);
    expect(ai.setReaderSelection).toHaveBeenCalledWith("b1", readerSelection(selection));
  });

  it("tells when the selection is gone", () => {
    vi.useFakeTimers();
    const ai = backend();
    const { result } = renderHook(() => useAiSelection(ai, "b1"));
    act(() => result.current(null));
    act(() => vi.advanceTimersByTime(SELECTION_DELAY_MS));
    expect(ai.setReaderSelection).toHaveBeenCalledWith("b1", null);
  });

  it("is quiet when the app refuses", async () => {
    vi.useFakeTimers();
    const ai = backend({ setReaderSelection: vi.fn(() => Promise.reject({ code: "invalid_value" })) });
    const { result } = renderHook(() => useAiSelection(ai, "b1"));
    act(() => result.current(null));
    await act(async () => vi.advanceTimersByTime(SELECTION_DELAY_MS));
    expect(ai.setReaderSelection).toHaveBeenCalledTimes(1);
  });
});

describe("useNoSpoiler", () => {
  const book = { id: "b1", noSpoiler: false } as BookSummary;

  it("starts as the book says and switches only after the app saved it", async () => {
    const ai = backend();
    const { result } = renderHook(() => useNoSpoiler(ai, book, vi.fn()));
    expect(result.current.on).toBe(false);
    await act(async () => result.current.toggle());
    expect(ai.setNoSpoiler).toHaveBeenCalledWith("b1", true);
    expect(result.current.on).toBe(true);
    const on = renderHook(() => useNoSpoiler(ai, { ...book, noSpoiler: true }, vi.fn()));
    expect(on.result.current.on).toBe(true);
  });

  it("stays as it was and reports when saving fails", async () => {
    const failed = vi.fn();
    const ai = backend({ setNoSpoiler: vi.fn(() => Promise.reject({ code: "not_found" })) });
    const { result } = renderHook(() => useNoSpoiler(ai, book, failed));
    await act(async () => result.current.toggle());
    expect(result.current.on).toBe(false);
    expect(failed).toHaveBeenCalledWith({ code: "not_found" });
  });
});
