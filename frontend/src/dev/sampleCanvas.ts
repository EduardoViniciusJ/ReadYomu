// Development only, part of sampleBackend.ts: the canvas of each book in memory.
import type { Canvas, CanvasStore } from "../contracts";

export function sampleCanvas(saved: Record<string, Canvas> = {}): CanvasStore {
  const boards = new Map(Object.entries(saved));
  const pictures = new Map<string, ArrayBuffer>();
  const write = <T extends { id: string }>(old: T[], changed: T[], removed: string[]) => {
    const all = new Map(old.map((item) => [item.id, item]));
    changed.forEach((item) => all.set(item.id, item));
    removed.forEach((id) => all.delete(id));
    return [...all.values()];
  };
  return {
    listCanvases: async () =>
      [...boards].map(([bookId, { nodes }]) => ({ bookId, cards: nodes.filter(({ kind }) => kind !== "group").length, updatedAt: 0 })),
    getCanvas: async (bookId) => boards.get(bookId) ?? { nodes: [], edges: [] },
    saveCanvas: async (bookId, { nodes, edges, removedNodes, removedEdges, strokes = [], removedStrokes = [], background }) => {
      const old: Canvas = boards.get(bookId) ?? { nodes: [], edges: [] };
      boards.set(bookId, {
        nodes: write(old.nodes, nodes, removedNodes),
        edges: write(old.edges, edges, removedEdges),
        strokes: write(old.strokes ?? [], strokes, removedStrokes).sort((a, b) => a.drawnAt - b.drawnAt),
        background: background === undefined ? old.background : (background ?? undefined),
      });
    },
    subscribeCanvas: async () => () => {},
    chooseCanvasImage: async () => null,
    addCanvasImage: async (_bookId, bytes) => {
      const id = crypto.randomUUID();
      pictures.set(id, bytes.slice().buffer);
      // Rust reads the size from the picture.
      return { id, width: 400, height: 300 };
    },
    readCanvasImage: async (_bookId, imageId) => {
      const picture = pictures.get(imageId);
      if (!picture) throw { code: "not_found" };
      return picture;
    },
    // The real one asks where to save; here nothing is written.
    exportCanvas: async () => true,
  };
}
