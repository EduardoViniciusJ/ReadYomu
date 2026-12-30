import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Canvas, CanvasChanges } from "../contracts";
import { board, textCard, uuid } from "./fixtures";
import { add, setText } from "./model";
import { canvasSaver, closedBoards } from "./saver";

beforeEach(() => void vi.useFakeTimers());
afterEach(async () => {
  await vi.runAllTimersAsync();
  vi.useRealTimers();
});
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const ofAi = (n: number) => textCard(n, { source: "ai" });

/** Rust, with a board the AI writes on too. */
function start() {
  const first = board([textCard(1)]);
  let disk = first;
  const store = {
    load: vi.fn(async (): Promise<Canvas> => structuredClone(disk)),
    save: vi.fn(async ({ nodes }: CanvasChanges) => {
      const changed = new Map(nodes.map((node) => [node.id, node]));
      const kept = disk.nodes.map((node) => changed.get(node.id) ?? node);
      disk = board([...kept, ...nodes.filter(({ id }) => !kept.some((node) => node.id === id))]);
    }),
  };
  const events = { saved: vi.fn(), failed: vi.fn(), refused: vi.fn(), refreshed: vi.fn((_canvas: Canvas) => {}) };
  const saver = canvasSaver("b1", first, store, events);
  /** The AI adds a card and the app says so. */
  const ai = (n: number) => {
    disk = board([...disk.nodes, ofAi(n)]);
    saver.refresh();
  };
  const ids = (canvas: Canvas | undefined) => canvas?.nodes.map(({ id }) => id);
  return { first, store, events, saver, ai, ids, disk: () => disk, shown: () => events.refreshed.mock.lastCall?.[0] };
}

/** An answer that waits until it is let go. */
function held() {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { gate, release: () => release() };
}

describe("a board the AI writes on", () => {
  it("shows what the AI did at once and saves nothing back", async () => {
    const { ai, shown, ids, store } = start();
    ai(2);
    await wait(0);
    expect(ids(shown())).toEqual([uuid(1), uuid(2)]);
    await wait(60_000);
    expect(store.save).not.toHaveBeenCalled();
  });

  it("keeps and saves what the user did and was not saved yet", async () => {
    const { first, saver, ai, shown, store, disk } = start();
    const mine = add(setText(first, uuid(1), "Meu"), textCard(3));
    saver.push(mine);
    ai(2);
    await wait(0);
    expect(shown()?.nodes.map(({ body }) => body)).toEqual(["Meu", "Texto 3", "Texto 2"]);
    await wait(500);
    expect(store.save.mock.calls.flatMap(([{ nodes }]) => nodes.map(({ id }) => id))).toEqual([uuid(1), uuid(3)]);
    expect(disk().nodes.map(({ body }) => body)).toEqual(["Meu", "Texto 2", "Texto 3"]);
  });

  it("never reads while a save runs, and reads right after it", async () => {
    const { first, saver, ai, shown, ids, store } = start();
    const { gate, release } = held();
    store.save.mockReturnValueOnce(gate);
    saver.push(setText(first, uuid(1), "Meu"));
    await wait(500);
    ai(2);
    await wait(100);
    expect(store.load).not.toHaveBeenCalled();
    release();
    await wait(0);
    expect(store.load).toHaveBeenCalledOnce();
    expect(ids(shown())).toEqual([uuid(1), uuid(2)]);
    // The disk of this test never took the text: what matters is what the user sees.
    expect(shown()?.nodes[0]?.source).toBeUndefined();
  });

  it("keeps what the user does while it reads, and reads again if the AI went on", async () => {
    const { first, saver, ai, shown, store, disk } = start();
    const { gate, release } = held();
    store.load.mockImplementationOnce(async () => {
      const old = structuredClone(disk());
      await gate;
      return old;
    });
    ai(2);
    await wait(0);
    saver.push(setText(first, uuid(1), "Meu"));
    ai(4);
    release();
    await wait(0);
    expect(store.load).toHaveBeenCalledTimes(2);
    expect(shown()?.nodes.map(({ body }) => body)).toEqual(["Meu", "Texto 2", "Texto 4"]);
    await wait(500);
    expect(disk().nodes[0]?.body).toBe("Meu");
  });

  it("tries again when it cannot read, and still saves", async () => {
    const { first, saver, ai, shown, ids, store, events } = start();
    store.load.mockRejectedValueOnce({ code: "database_error" });
    saver.push(setText(first, uuid(1), "Meu"));
    ai(2);
    await wait(500);
    expect(store.save).toHaveBeenCalledOnce();
    expect(events.refreshed).not.toHaveBeenCalled();
    await wait(5_000);
    expect(ids(shown())).toEqual([uuid(1), uuid(2)]);
    expect(shown()?.nodes[0]?.body).toBe("Meu");
  });

  it("drops a refused step under the names the history knows it by", async () => {
    const { first, saver, ai, store, events } = start();
    const bad = setText(first, uuid(1), "ruim");
    store.save.mockRejectedValue({ code: "invalid_value" });
    saver.push(bad);
    ai(2);
    await wait(0);
    const [saved, dropped] = events.refused.mock.lastCall ?? [];
    expect(saved.nodes.map(({ body }: { body: string }) => body)).toEqual(["Texto 1", "Texto 2"]);
    expect(dropped.has(bad)).toBe(true);
  });

  it("once closed, saves what is left and reads no more", async () => {
    const { first, saver, ai, store, disk } = start();
    saver.push(setText(first, uuid(1), "Meu"));
    saver.close();
    ai(2);
    await wait(60_000);
    expect(store.load).not.toHaveBeenCalled();
    expect(disk().nodes[0]?.body).toBe("Meu");
    expect(closedBoards.notice()).toBeNull();
  });
});

describe("a board that is full once the AI wrote on it", () => {
  const full = { code: "canvas_full" };

  it("reads it again and saves what the user did", async () => {
    const { first, saver, store, events, disk } = start();
    // The AI took the last places and the app has not said so yet.
    store.save.mockRejectedValueOnce(full);
    saver.push(add(first, textCard(3)));
    await wait(500);
    expect(store.load).toHaveBeenCalledOnce();
    expect(events.refused).not.toHaveBeenCalled();
    expect(disk().nodes.map(({ id }) => id)).toContain(uuid(3));
  });

  it("does so after the board closed too", async () => {
    const { first, saver, store, disk } = start();
    store.save.mockRejectedValueOnce(full);
    saver.push(add(first, textCard(3)));
    saver.close();
    await wait(0);
    expect(disk().nodes.map(({ id }) => id)).toContain(uuid(3));
    expect(closedBoards.notice()).toBeNull();
  });

  it("keeps what the user did when it cannot read again yet", async () => {
    const { first, saver, store, events, disk } = start();
    store.save.mockRejectedValueOnce(full);
    store.load.mockRejectedValueOnce({ code: "database_error" });
    saver.push(add(first, textCard(3)));
    await wait(500);
    expect(events.refused).not.toHaveBeenCalled();
    await wait(5_000);
    expect(disk().nodes.map(({ id }) => id)).toContain(uuid(3));
  });

  it("gives up when it does not fit even so", async () => {
    const { first, saver, store, events } = start();
    store.save.mockRejectedValue(full);
    saver.push(add(first, textCard(3)));
    await wait(60_000);
    expect(events.refused).toHaveBeenCalledOnce();
  });
});

it("drops a refused step under every name the history knows it by", async () => {
  const { first, saver, ai, store, events, shown } = start();
  store.save.mockRejectedValueOnce({ code: "database_error" }).mockRejectedValueOnce({ code: "database_error" }).mockRejectedValue({ code: "invalid_value" });
  saver.push(setText(first, uuid(1), "ruim"));
  ai(2);
  await wait(0);
  const middle = shown();
  ai(3);
  await wait(0);
  const last = shown();
  expect(middle).not.toBe(last);
  ai(4);
  await wait(0);
  const [, dropped] = events.refused.mock.lastCall ?? [];
  expect([middle, last].map((canvas) => dropped.has(canvas))).toEqual([true, true]);
});
