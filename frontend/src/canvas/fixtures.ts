// For the tests of the canvas.
import { vi } from "vitest";
import type { BookNote, Canvas, CanvasNode, CanvasStroke, Highlight } from "../contracts";

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function textCard(n: number, more: Partial<CanvasNode> = {}): CanvasNode {
  return { id: uuid(n), kind: "text", highlightId: null, noteId: null, groupId: null, x: n * 300, y: 0, w: 200, h: 100, body: `Texto ${n}`, color: null, ...more };
}

export const highlightCard = (n: number, highlightId: string, more: Partial<CanvasNode> = {}) =>
  textCard(n, { kind: "highlight", highlightId, body: "", ...more });

export const board = (nodes: CanvasNode[], edges: Canvas["edges"] = []): Canvas => ({ nodes, edges });

/** A straight line at `y: n * 100`, drawn after the ones with a smaller `n`. */
export const stroke = (n: number, more: Partial<CanvasStroke> = {}): CanvasStroke => ({
  id: uuid(1_000 + n),
  tool: "pen",
  color: null,
  size: 4,
  points: [0, n * 100, 50, n * 100, 100, n * 100],
  pressures: null,
  drawnAt: n,
  ...more,
});

export function highlight(id: string, more: Partial<Highlight> = {}): Highlight {
  return {
    id,
    segment: 2,
    offset: 40,
    anchor: { cfi: "epubcfi(/6/6!/4/2)" },
    quote: `Trecho ${id}`,
    prefix: "",
    suffix: "",
    color: "green",
    source: "user",
    note: null,
    orphan: false,
    chapter: "Capítulo 3",
    page: 41,
    createdAt: 0,
    updatedAt: 0,
    ...more,
  };
}

export const wholeBookNote = (id: string, body: string): BookNote => ({
  id,
  segment: null,
  offset: null,
  anchor: null,
  body,
  source: "user",
  chapter: null,
  page: null,
  createdAt: 0,
  updatedAt: 0,
});

/** jsdom has no layout: every element is measured as its own style says. */
export function fakeLayout() {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(target: Element) {
        queueMicrotask(() => this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver));
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "DOMMatrixReadOnly",
    class {
      m22 = 1;
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return Number.parseFloat(this.style.width) || 800;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return Number.parseFloat(this.style.height) || 600;
  });
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => document.querySelector("[data-canvas-board]") });
}
