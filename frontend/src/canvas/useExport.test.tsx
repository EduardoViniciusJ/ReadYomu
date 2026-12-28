import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { Canvas } from "../contracts";
import { board, textCard, uuid } from "./fixtures";
import { useExport } from "./useExport";

// The library draws the cards out of the screen only when the export starts, and an arrow
// only after its two cards were measured. Here the frame is made by hand, to be late.

beforeAll(() => Promise.all([import("./export/exportBoard"), import("./export/readBoard")]).then(() => {}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.replaceChildren();
});

const ARROW = "M0 0C1 1 2 2 3 3";
const CARD = `<div class="canvas-card"></div>`;
const cardHtml = (n: number, inside = CARD) => `<div class="react-flow__node" data-id="${uuid(n)}">${inside}</div>`;
const arrowHtml = `<svg><g class="react-flow__edge"><path class="react-flow__edge-path" d="${ARROW}"></path></g></svg>`;
const linked = board([textCard(1), textCard(2)], [{ id: uuid(9), fromId: uuid(1), toId: uuid(2), label: "" }]);

function exporting(canvas: Canvas, html: string) {
  const frame = document.createElement("div");
  frame.innerHTML = `<div class="react-flow"><div class="react-flow__viewport">${html}</div></div>`;
  document.body.append(frame);
  const exportCanvas = vi.fn(async (_book: string, _bytes: Uint8Array) => true);
  const onDone = vi.fn();
  const options = { frame: { current: frame }, canvas, bookId: "b1", store: { exportCanvas }, pictures: {}, onDone, onError: vi.fn() };
  const { result } = renderHook(() => useExport(options as never));
  act(() => result.current.start("svg"));
  const file = () => new TextDecoder().decode(exportCanvas.mock.lastCall?.[1]);
  return { viewport: frame.querySelector(".react-flow__viewport") as Element, exportCanvas, onDone, file };
}

it("waits for the arrows, which come after their cards", async () => {
  const { viewport, onDone, file } = exporting(linked, cardHtml(1) + cardHtml(2));
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
  viewport.insertAdjacentHTML("beforeend", arrowHtml);
  await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(file()).toContain(`d="${ARROW}"`);
  expect(onDone).toHaveBeenCalledExactlyOnceWith("canvasExported");
});

const picture = board([textCard(1, { kind: "image", body: "", imageId: "p1" })]);
it.each([
  ["an arrow", linked, cardHtml(1) + cardHtml(2), "canvasExportedPartly"],
  ["a card", linked, cardHtml(1) + arrowHtml, "canvasExportedPartly"],
  ["a picture", picture, cardHtml(1, `<div class="canvas-card"><p data-loading>…</p></div>`), "canvasExportedWithout"],
])("says the file is not whole when %s does not come in time", async (_, canvas, html, key) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  const { onDone } = exporting(canvas, html);
  for (let second = 0; second < 25; second++) await act(() => vi.advanceTimersByTimeAsync(1_000));
  vi.useRealTimers();
  await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(onDone).toHaveBeenCalledExactlyOnceWith(key);
});
