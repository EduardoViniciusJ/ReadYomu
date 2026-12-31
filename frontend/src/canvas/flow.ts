import { type Edge, type Node, type NodeHandle, Position } from "@xyflow/react";
import type { BookNote, Canvas, CanvasEdge, CanvasNode, Highlight } from "../contracts";
import type { Rect, Shown } from "./model";

// Between the canvas, as it is saved, and what the library draws. The library also keeps
// there what is only of the screen: the selection and a drag not finished yet.

export type FlowNode = Node<{ node: CanvasNode; shown: Highlight | BookNote | null }, "card" | "frame" | "page" | "picture" | "shape">;
const TYPES = { highlight: "card", note: "card", text: "card", group: "frame", page: "page", image: "picture", shape: "shape" } as const satisfies Record<CanvasNode["kind"], FlowNode["type"]>;
export type FlowEdge = Edge<{ edge: CanvasEdge }, "arrow">;

export function flowNodes(canvas: Canvas, shown: Shown, before: FlowNode[], label: (node: CanvasNode, item: Highlight | BookNote | null) => string): FlowNode[] {
  const old = new Map(before.map((node) => [node.id, node]));
  const groups = new Map(canvas.nodes.filter(({ kind }) => kind === "group").map((node) => [node.id, node]));
  // The library wants a group before its cards.
  const ordered = [...groups.values(), ...canvas.nodes.filter(({ kind }) => kind !== "group")];
  return ordered.map((node) => {
    const item = shown.highlights.get(node.highlightId ?? "") ?? shown.notes.get(node.noteId ?? "") ?? null;
    const parent = groups.get(node.groupId ?? "");
    const position = { x: node.x - (parent?.x ?? 0), y: node.y - (parent?.y ?? 0) };
    const last = old.get(node.id);
    const same =
      last?.data.node === node &&
      last.data.shown === item &&
      last.parentId === parent?.id &&
      last.position.x === position.x &&
      last.position.y === position.y;
    if (same) return last;
    // In the hand of the user: the board may change under it, but only they move it.
    if (last && (last.dragging || last.resizing)) return { ...last, data: { node, shown: item } };
    return {
      id: node.id,
      type: TYPES[node.kind],
      position,
      parentId: parent?.id,
      width: node.w,
      height: node.h,
      zIndex: node.kind === "group" ? 0 : 1,
      data: { node, shown: item },
      ariaLabel: label(node, item),
      selected: last?.selected ?? false,
      // With these two the library knows a card without measuring it. Otherwise it puts all of
      // them on the page as the board opens, also the ones far from the view.
      measured: { width: node.w, height: node.h },
      handles: handlesOf(node),
    };
  });
}

/** As big as in canvas.css. */
const HANDLE = 10;
const known = new Map<string, NodeHandle[]>();

/** Where an arrow is pulled from: the middle of each side. Cards of the same size share them. */
function handlesOf({ w, h }: Rect): NodeHandle[] {
  const size = `${w} ${h}`;
  const same = known.get(size);
  if (same) return same;
  const at = (id: Side, position: Position, x: number, y: number): NodeHandle => ({ id, type: "source", position, x: x - HANDLE / 2, y: y - HANDLE / 2, width: HANDLE, height: HANDLE });
  const handles = [at("left", Position.Left, 0, h / 2), at("right", Position.Right, w, h / 2), at("top", Position.Top, w / 2, 0), at("bottom", Position.Bottom, w / 2, h)];
  known.set(size, handles);
  return handles;
}

export function flowEdges(canvas: Canvas, before: FlowEdge[], label: (edge: CanvasEdge) => string): FlowEdge[] {
  const old = new Map(before.map((edge) => [edge.id, edge]));
  return canvas.edges.map((edge) => {
    const last = old.get(edge.id);
    if (last?.data?.edge === edge) return last;
    return {
      id: edge.id,
      type: "arrow",
      source: edge.fromId,
      target: edge.toId,
      data: { edge },
      ariaLabel: label(edge),
      markerEnd: { type: "arrowclosed", width: 18, height: 18 } as FlowEdge["markerEnd"],
      selected: last?.selected ?? false,
    };
  });
}

/** Where everything is on the board, not inside its group. */
export function rectsOf(nodes: FlowNode[]): Map<string, Rect> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return new Map(
    nodes.map((node) => {
      const parent = byId.get(node.parentId ?? "")?.position ?? { x: 0, y: 0 };
      const { node: saved } = node.data;
      const rect = { x: node.position.x + parent.x, y: node.position.y + parent.y, w: node.width ?? saved.w, h: node.height ?? saved.h };
      return [node.id, rect];
    }),
  );
}

/** Only what the user has just moved or resized, and what is in it. */
export function movedRects(nodes: FlowNode[], ids: ReadonlySet<string>): Map<string, Rect> {
  const moved = new Set(nodes.filter(({ id, parentId = "" }) => ids.has(id) || ids.has(parentId)).map(({ id }) => id));
  return new Map([...rectsOf(nodes)].filter(([id]) => moved.has(id)));
}

export type Side = "left" | "right" | "top" | "bottom";

/** The sides that face each other, so an arrow never crosses its own cards. */
export function facingSides(from: Rect, to: Rect): [Side, Side] {
  const dx = to.x + to.w / 2 - (from.x + from.w / 2);
  const dy = to.y + to.h / 2 - (from.y + from.h / 2);
  if (Math.abs(dx) / (from.w + to.w) >= Math.abs(dy) / (from.h + to.h)) return dx >= 0 ? ["right", "left"] : ["left", "right"];
  return dy >= 0 ? ["bottom", "top"] : ["top", "bottom"];
}

export function middleOf({ x, y, w, h }: Rect, side: Side) {
  return {
    x: side === "left" ? x : side === "right" ? x + w : x + w / 2,
    y: side === "top" ? y : side === "bottom" ? y + h : y + h / 2,
  };
}
