import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Canvas, CanvasChanges, Highlight } from "../contracts";
import { board, highlight, highlightCard, textCard, uuid } from "./fixtures";
import { add, remove, setText } from "./model";
import { closedBoards } from "./saver";
import { useCanvas } from "./useCanvas";

beforeEach(() => void vi.useFakeTimers());
afterEach(async () => {
  cleanup();
  await vi.runAllTimersAsync();
  vi.useRealTimers();
});

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function start(saved: Canvas = board([textCard(1)]), shown: Highlight[] = []) {
  const backend = {
    listCanvases: vi.fn(async () => []),
    getCanvas: vi.fn(async () => saved),
    saveCanvas: vi.fn(async (_book: string, _changes: CanvasChanges) => {}),
  };
  const none: never[] = [];
  const hook = renderHook(({ open, highlights }) => useCanvas(backend, "b1", open, highlights, none), {
    initialProps: { open: true, highlights: shown },
    wrapper: StrictMode,
  });
  await wait(0);
  return { backend, ...hook, write: (text: string) => act(() => hook.result.current.change((canvas) => setText(canvas, uuid(1), text))) };
}

describe("saving the canvas", () => {
  it("saves once, half a second after the last change, only what changed", async () => {
    const { backend, write } = await start(board([textCard(1), textCard(2)]));
    write("a");
    await wait(300);
    write("ab");
    await wait(499);
    expect(backend.saveCanvas).not.toHaveBeenCalled();
    await wait(1);
    const changes = { nodes: [textCard(1, { body: "ab" })], edges: [], removedNodes: [], removedEdges: [] };
    expect(backend.saveCanvas).toHaveBeenCalledExactlyOnceWith("b1", changes);
  });

  it("never saves without a change, nor before the board loads", async () => {
    const { backend, rerender, unmount, result } = await start();
    await wait(1_000);
    rerender({ open: false, highlights: [] });
    unmount();
    expect(backend.saveCanvas).not.toHaveBeenCalled();
    backend.getCanvas.mockRejectedValue({ code: "database_error" });
    const failed = renderHook(() => useCanvas(backend, "b1", true, [], []));
    await wait(0);
    act(() => failed.result.current.change((canvas) => add(canvas, textCard(2))));
    failed.unmount();
    await wait(1_000);
    expect(failed.result.current).toMatchObject({ canvas: null, problem: { kind: "load", key: "errorDatabase" } });
    expect(backend.saveCanvas).not.toHaveBeenCalled();
    expect(result.current.canvas).toBeTruthy();
  });

  it("keeps a change that was not saved and sends it with the next one", async () => {
    const { backend, write, result } = await start(board([textCard(1)]));
    backend.saveCanvas.mockRejectedValueOnce({ code: "database_error" });
    write("a");
    await wait(500);
    expect(result.current.problem).toEqual({ kind: "save", key: "errorDatabase" });
    expect(result.current.canvas?.nodes[0]?.body).toBe("a");
    act(() => result.current.change((canvas) => add(canvas, textCard(2))));
    await wait(500);
    expect(backend.saveCanvas.mock.lastCall?.[1].nodes).toEqual([textCard(1, { body: "a" }), textCard(2)]);
    expect(result.current.problem).toBeNull();
  });

  it("saves at once when the board closes, the book closes or the window hides", async () => {
    const { backend, write, rerender, unmount } = await start();
    write("a");
    rerender({ open: false, highlights: [] });
    await wait(0);
    expect(backend.saveCanvas).toHaveBeenCalledTimes(1);
    write("b");
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await wait(0);
    expect(backend.saveCanvas).toHaveBeenCalledTimes(2);
    write("c");
    unmount();
    await wait(0);
    expect(backend.saveCanvas.mock.lastCall?.[1].nodes[0]?.body).toBe("c");
  });

  it("opens again only after the last save ended", async () => {
    const { backend, write, unmount } = await start();
    let saved = () => {};
    backend.saveCanvas.mockReturnValueOnce(new Promise<void>((resolve) => (saved = resolve)));
    write("a");
    unmount();
    backend.getCanvas.mockClear();
    renderHook(() => useCanvas(backend, "b1", true, [], []));
    await wait(100);
    expect(backend.getCanvas).not.toHaveBeenCalled();
    saved();
    await wait(0);
    expect(backend.getCanvas).toHaveBeenCalled();
  });
});

describe("a save that fails", () => {
  const busy = { code: "database_error" };
  const bodies = (canvas: Canvas | null) => canvas?.nodes.map(({ body }) => body);
  /** Rust that never takes this text. */
  const refusing = (text: string) => async (_book: string, { nodes }: CanvasChanges) => {
    if (nodes.some(({ body }) => body === text)) throw { code: "invalid_value" };
  };

  it("goes again by itself, without another change", async () => {
    const { backend, write, result } = await start();
    backend.saveCanvas.mockRejectedValueOnce(busy).mockRejectedValueOnce(busy);
    write("a");
    await wait(500);
    expect(result.current.problem?.kind).toBe("save");
    await wait(5_000);
    expect(backend.saveCanvas).toHaveBeenCalledTimes(2);
    expect(result.current.problem?.kind).toBe("save");
    await wait(5_000);
    expect(backend.saveCanvas).toHaveBeenCalledTimes(3);
    expect(backend.saveCanvas.mock.lastCall?.[1].nodes[0]?.body).toBe("a");
    expect(result.current.problem).toBeNull();
    await wait(60_000);
    expect(backend.saveCanvas).toHaveBeenCalledTimes(3);
  });

  it("is told and goes on after the board closed; the board opens again only when it is saved", async () => {
    const { backend, write, unmount } = await start();
    backend.saveCanvas.mockRejectedValueOnce(busy).mockRejectedValueOnce(busy);
    write("a");
    unmount();
    await wait(0);
    expect(closedBoards.notice()).toBe("waiting");
    backend.getCanvas.mockClear();
    renderHook(() => useCanvas(backend, "b1", true, [], []));
    await wait(5_000);
    expect(backend.getCanvas).not.toHaveBeenCalled();
    expect(closedBoards.notice()).toBe("waiting");
    await wait(5_000);
    expect(backend.saveCanvas.mock.lastCall?.[1].nodes[0]?.body).toBe("a");
    expect(backend.getCanvas).toHaveBeenCalledOnce();
    expect(closedBoards.notice()).toBeNull();
  });

  it("undoes only what Rust refuses, says so, and saves what comes next", async () => {
    const { backend, write, result } = await start();
    backend.saveCanvas.mockImplementation(refusing("ruim"));
    act(() => result.current.change((canvas) => add(canvas, textCard(2))));
    write("bom");
    write("ruim");
    act(() => result.current.change((canvas) => add(canvas, textCard(3))));
    await wait(500);
    expect(bodies(result.current.canvas)).toEqual(["bom", "Texto 2"]);
    expect(result.current.problem).toEqual({ kind: "refused", key: "canvasUndone" });
    const calls = backend.saveCanvas.mock.calls.length;
    await wait(60_000);
    expect(backend.saveCanvas).toHaveBeenCalledTimes(calls);

    write("outro");
    await wait(500);
    expect(backend.saveCanvas).toHaveBeenCalledTimes(calls + 1);
    expect(backend.saveCanvas.mock.lastCall?.[1].nodes).toEqual([textCard(1, { body: "outro" })]);
    expect(result.current.problem).toBeNull();
    // The refused step is not one to go back to.
    act(() => result.current.undo());
    expect(bodies(result.current.canvas)).toEqual(["bom", "Texto 2"]);
    act(() => result.current.undo());
    expect(bodies(result.current.canvas)).toEqual(["Texto 1", "Texto 2"]);
  });

  it("is told when Rust refuses it after the board closed", async () => {
    const { backend, write, unmount } = await start();
    backend.saveCanvas.mockImplementation(refusing("ruim"));
    write("ruim");
    unmount();
    await wait(0);
    expect(closedBoards.notice()).toBe("refused");
    act(() => closedBoards.dismiss());
    expect(closedBoards.notice()).toBeNull();
  });
});

describe("a highlight deleted with the board open", () => {
  const h1 = highlight("h1");
  it("becomes text on the board, also when an undone step brings its card back", async () => {
    const { result, rerender } = await start(board([highlightCard(1, "h1")]), [h1]);
    act(() => result.current.change((canvas) => remove(canvas, new Set([uuid(1)]))));
    rerender({ open: true, highlights: [] });
    act(() => result.current.undo());
    expect(result.current.canvas?.nodes).toEqual([textCard(1, { body: "Trecho h1", color: "green" })]);
  });

  it("changes the card in place, without a step to undo", async () => {
    const { result, rerender } = await start(board([highlightCard(1, "h1")]), [h1]);
    rerender({ open: true, highlights: [] });
    expect(result.current.canvas?.nodes[0]?.kind).toBe("text");
    expect(result.current.canUndo).toBe(false);
  });
});

it("refuses what does not fit, and says why", async () => {
  const { result } = await start(board(Array.from({ length: 2_000 }, (_, n) => textCard(n))));
  act(() => result.current.change((canvas) => add(canvas, textCard(5_000))));
  expect(result.current.canvas?.nodes).toHaveLength(2_000);
  expect(result.current.problem).toEqual({ kind: "refused", key: "errorCanvasFull" });
});
