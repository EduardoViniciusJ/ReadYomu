import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArrivedBy, ReadingStep } from "../contracts";
import { inOrder, positionSaver } from "./position";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const at = (progress: number, arrivedBy: ArrivedBy = "reading"): ReadingStep => ({
  cfi: `epubcfi(/6/${progress})`,
  progress,
  segment: 0,
  offset: progress,
  visibleEnd: { segment: 0, offset: progress },
  arrivedBy,
});

describe("positionSaver", () => {
  it("saves only the last position after a quiet moment", () => {
    const save = vi.fn(async () => {});
    const saver = positionSaver(save, 1000);
    saver.push(at(1));
    vi.advanceTimersByTime(600);
    saver.push(at(2));
    vi.advanceTimersByTime(999);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledExactlyOnceWith(at(2));
  });

  it("saves what is pending when the reader closes, and only once", () => {
    const save = vi.fn(async () => {});
    const saver = positionSaver(save, 1000);
    saver.push(at(3));
    saver.flush();
    vi.advanceTimersByTime(5000);
    saver.flush();
    expect(save).toHaveBeenCalledExactlyOnceWith(at(3));
  });

  it("does not break when the save fails", async () => {
    const saver = positionSaver(() => Promise.reject(new Error("disk")), 10);
    saver.push(at(4));
    expect(() => saver.flush()).not.toThrow();
  });

  it("never mixes reading and a jump in one save", () => {
    const saved: ReadingStep[] = [];
    const saver = positionSaver(async (step) => void saved.push(step), 1000);
    for (const step of [at(1), at(2), at(9, "jump")]) saver.push(step);
    expect(saved).toEqual([at(2)]);
    saver.flush();
    return vi.waitFor(() => expect(saved).toEqual([at(2), at(9, "jump")]));
  });
});

describe("positionSaver, flush", () => {
  it("resolves when the position is on disk and fails when it is not", async () => {
    let fail = false;
    const save = vi.fn(async () => {
      if (fail) throw new Error("disk");
    });
    const saver = positionSaver(save, 1000);
    await saver.flush();
    saver.push(at(1));
    await saver.flush();
    expect(save).toHaveBeenCalledOnce();
    fail = true;
    saver.push(at(2));
    await expect(saver.flush()).rejects.toThrow("disk");
  });
});

describe("inOrder", () => {
  it("waits for the save before, even a failed one", async () => {
    const started: number[] = [];
    const ends: (() => void)[] = [];
    const save = inOrder((value: number) => {
      started.push(value);
      return new Promise<void>((resolve, reject) => ends.push(value === 1 ? () => reject(new Error("disk")) : resolve));
    });
    const first = save(1);
    const second = save(2);
    expect(started).toEqual([1]);
    ends[0]?.();
    await expect(first).rejects.toThrow("disk");
    await vi.waitFor(() => expect(started).toEqual([1, 2]));
    ends[1]?.();
    await second;
  });
});
