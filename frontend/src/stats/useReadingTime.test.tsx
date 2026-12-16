import { cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useReadingTime } from "./useReadingTime";

const recordReading = vi.fn<(bookId: string, seconds: number) => Promise<void>>();
const backend = { recordReading };
let focused = true;

beforeEach(() => {
  focused = true;
  recordReading.mockReset().mockResolvedValue();
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const open = (bookId: string | null = "b1") =>
  renderHook(({ id }) => useReadingTime(backend, id), { initialProps: { id: bookId }, wrapper: StrictMode });
const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1_000);
const sent = () => recordReading.mock.calls.map(([, seconds]) => seconds);
const total = () => sent().reduce((sum, seconds) => sum + seconds, 0);

describe("reading time", () => {
  it("counts once, even with the double effects of StrictMode", async () => {
    open();
    await pass(90);
    expect(recordReading.mock.calls).toEqual([["b1", 30], ["b1", 30], ["b1", 30]]);
  });

  it("counts hours on the same page, without any input", async () => {
    open();
    await pass(2 * 3_600);
    expect(total()).toBe(2 * 3_600);
  });

  it("counts nothing without a book", async () => {
    open(null);
    await pass(120);
    expect(recordReading).not.toHaveBeenCalled();
  });

  it("stops in another program and sends what it had", async () => {
    open();
    await pass(10);
    focused = false;
    await pass(600);
    expect(sent()).toEqual([10]);
    focused = true;
    await pass(31);
    expect(sent()).toEqual([10, 30]);
  });

  it("stops while the window is hidden", async () => {
    open();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await pass(600);
    expect(total()).toBe(0);
  });

  it("goes on when the focus moves into the frame of the book", async () => {
    open();
    await pass(10);
    window.dispatchEvent(new Event("blur"));
    await pass(20);
    expect(sent()).toEqual([30]);
  });

  it("sends the rest when the book closes or changes", async () => {
    const { rerender, unmount } = open();
    await pass(12);
    rerender({ id: "b2" });
    await pass(7);
    unmount();
    await pass(60);
    expect(recordReading.mock.calls).toEqual([["b1", 12], ["b2", 7]]);
  });

  it("uses the real time between two looks, because timers run late", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    open();
    for (let look = 1; look <= 20; look++) {
      clock.mockReturnValue(look * 1_500);
      await pass(1);
    }
    expect(sent()).toEqual([30]);
  });

  it("drops the hours of a suspended computer", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    const { unmount } = open();
    clock.mockReturnValue(1_000);
    await pass(1);
    clock.mockReturnValue(8 * 3_600_000);
    await pass(1);
    clock.mockReturnValue(8 * 3_600_000 + 1_000);
    await pass(1);
    unmount();
    expect(sent()).toEqual([2]);
  });

  it("joins a failed send to the next one, up to a minute", async () => {
    recordReading.mockRejectedValueOnce({ code: "database_error" });
    open();
    await pass(60);
    expect(sent()).toEqual([30, 60]);

    recordReading.mockClear().mockRejectedValue({ code: "database_error" });
    await pass(120);
    expect(sent()).toEqual([30, 60, 60, 60]);
  });
});
