import { afterEach, expect, it, vi } from "vitest";
import { board, textCard } from "../fixtures";
import { readBoard } from "./readBoard";

afterEach(() => vi.restoreAllMocks());

it("reads the board at its own size, whatever the zoom, and leaves the zoom as it was", () => {
  const frame = document.createElement("div");
  frame.innerHTML = `<div class="react-flow"><div class="react-flow__viewport" style="transform: translate(9px, 9px) scale(0.1)">
    <div class="react-flow__node" data-id="${textCard(1).id}"><div class="canvas-card"><p>Texto</p></div></div></div></div>`;
  document.body.append(frame);
  const viewport = frame.querySelector(".react-flow__viewport") as HTMLElement;
  const seen = new Set<string>();
  Range.prototype.getClientRects = () => {
    seen.add(viewport.style.transform);
    return [new DOMRect(0, 0, 5, 9)] as unknown as DOMRectList;
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    clearRect() {}, fillRect() {}, getImageData: () => ({ data: [1, 2, 3, 255] }), measureText: () => ({ fontBoundingBoxAscent: 7 }),
  } as never);
  expect(readBoard(frame, board([textCard(1)]))?.items.map(({ kind }) => kind)).toContain("box");
  expect([...seen]).toEqual(["none"]);
  expect(viewport.style.transform).toBe("translate(9px, 9px) scale(0.1)");
  frame.remove();
});
