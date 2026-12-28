import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AiPassages, HighlightPlace, PassageRequest } from "../../contracts";
import type { BookViewControls } from "../types";
import { usePassageRequests } from "./usePassageRequests";

const request = (requestId: string, bookId = "b1"): PassageRequest => ({ requestId, bookId, waitMs: 10_000, parts: [], prefix: "", suffix: "" });
const place: HighlightPlace = { segment: 0, offset: 0, anchor: { cfi: "epubcfi(/6/2)" }, quote: "mar", prefix: "", suffix: "" };

function open(locate: BookViewControls["locate"] | null, overrides: Partial<AiPassages> = {}) {
  let ask = (_passage: PassageRequest) => {};
  const unsubscribe = vi.fn();
  const placePassage = vi.fn(async (_requestId: string, _place: HighlightPlace | null) => {});
  const backend: AiPassages = {
    subscribePassages: async (listener) => {
      ask = listener;
      return unsubscribe;
    },
    placePassage,
    ...overrides,
  };
  // Null while the book opens.
  const controls = { current: locate === null ? null : ({ locate } as BookViewControls) };
  const hook = renderHook(() => usePassageRequests(backend, "b1", controls));
  return { ...hook, placePassage, unsubscribe, ask: (passage: PassageRequest) => ask(passage) };
}

describe("usePassageRequests", () => {
  it("answers each request with the place the view found", async () => {
    const locate = vi.fn(async () => place);
    const { ask, placePassage } = open(locate);
    ask(request("r1"));
    await vi.waitFor(() => expect(placePassage).toHaveBeenCalledExactlyOnceWith("r1", place));
    expect(locate).toHaveBeenCalledExactlyOnceWith(request("r1"));
  });

  it("answers null when there is no place: not found, another book, a failure, or still opening", async () => {
    const locate = vi.fn(async () => place);
    const other = open(locate);
    other.ask(request("r1", "b2"));
    await vi.waitFor(() => expect(other.placePassage).toHaveBeenCalledExactlyOnceWith("r1", null));
    expect(locate).not.toHaveBeenCalled();
    for (const view of [open(async () => null), open(() => Promise.reject(new Error("broken"))), open(undefined), open(null)]) {
      view.ask(request("r1"));
      await vi.waitFor(() => expect(view.placePassage).toHaveBeenCalledExactlyOnceWith("r1", null));
    }
  });

  it("looks for one at a time, and goes on after an answer that came too late", async () => {
    const found: ((place: HighlightPlace) => void)[] = [];
    const locate = vi.fn(() => new Promise<HighlightPlace>((resolve) => found.push(resolve)));
    const placePassage = vi.fn(() => Promise.reject({ code: "passage_not_wanted" }));
    const { ask } = open(locate, { placePassage });
    ask(request("r1"));
    ask(request("r2"));
    await vi.waitFor(() => expect(locate).toHaveBeenCalledOnce());
    found[0]?.(place);
    await vi.waitFor(() => expect(locate).toHaveBeenCalledTimes(2));
    found[1]?.(place);
    await vi.waitFor(() => expect(placePassage).toHaveBeenLastCalledWith("r2", place));
  });

  it("does not look for a passage nobody waits for any more", async () => {
    const found: ((place: HighlightPlace) => void)[] = [];
    const locate = vi.fn((_passage: PassageRequest) => new Promise<HighlightPlace>((resolve) => found.push(resolve)));
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    const { ask, placePassage } = open(locate);
    for (const id of ["r1", "r2"]) ask(request(id));
    await vi.waitFor(() => expect(locate).toHaveBeenCalledOnce());
    now.mockReturnValue(9_000);
    ask(request("r3"));
    // The first one took longer than the second could wait.
    now.mockReturnValue(10_001);
    found[0]?.(place);
    await vi.waitFor(() => expect(locate).toHaveBeenCalledTimes(2));
    expect(locate.mock.calls.map(([passage]) => passage.requestId)).toEqual(["r1", "r3"]);
    found[1]?.(place);
    await vi.waitFor(() => expect(placePassage).toHaveBeenLastCalledWith("r3", place));
  });

  it("stops listening when the book closes, and is quiet if it never could", async () => {
    const { unmount, unsubscribe } = open(async () => place);
    unmount();
    await vi.waitFor(() => expect(unsubscribe).toHaveBeenCalledOnce());
    open(async () => place, { subscribePassages: () => Promise.reject(new Error("no")) }).unmount();
  });
});
