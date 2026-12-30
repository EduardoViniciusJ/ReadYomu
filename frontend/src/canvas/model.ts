import type { BookNote, Canvas, CanvasChanges, CanvasColor, CanvasEdge, CanvasNode, CanvasStroke, HexColor, Highlight } from "../contracts";
import { fitsDrawing } from "./strokes";

// The rules of the board, without a screen. Nothing here changes a canvas in place:
// whatever did not change is the same object, and that is how `changesBetween` tells.

/** The limits are Rust's (crates/domain/src/canvas.rs). */
export const MAX_CARD_TEXT = 32_000;
export const MAX_LABEL = 200;
export const MAX_NODES = 2_000;
export const MAX_EDGES = 4_000;
const MAX_PLACE = 1_000_000;
export const MAX_SIDE = 10_000;
export const MIN_CARD = { w: 140, h: 60 };

const GROUP_MARGIN = 24;
/** The title of the group is above its cards. */
const GROUP_TITLE = 40;

export interface Point {
  x: number;
  y: number;
}
export interface Rect extends Point {
  w: number;
  h: number;
}

/** What a new card shows of the book. */
export interface CardSource {
  kind: "highlight" | "note";
  id: string;
}

const EMPTY = { highlightId: null, noteId: null, groupId: null, body: "", color: null };

export function newCard(source: CardSource | null, center: Point, text = ""): CanvasNode {
  // About how tall the text gets, so most cards need no resizing.
  const lines = text.split("\n").reduce((sum, line) => sum + Math.ceil(line.length / 34) + (line ? 0 : 1), 0);
  const size = { w: 260, h: Math.min(320, Math.max(100, lines * 20 + 56)) };
  const shown = source?.kind === "highlight" ? { highlightId: source.id } : source ? { noteId: source.id } : {};
  const place = { x: Math.round(center.x - size.w / 2), y: Math.round(center.y - size.h / 2) };
  return { id: crypto.randomUUID(), kind: source?.kind ?? "text", ...EMPTY, ...shown, ...place, ...size };
}

export const isFull = ({ nodes, edges, strokes }: Canvas) => nodes.length > MAX_NODES || edges.length > MAX_EDGES || !fitsDrawing(strokes ?? []);

/** A card dropped inside a group goes into it. */
export function add(canvas: Canvas, node: CanvasNode): Canvas {
  const groupId = node.kind === "group" ? null : groupAt(canvas.nodes, node);
  return { ...canvas, nodes: [...canvas.nodes, { ...node, ...onBoard(node), groupId }] };
}

/** The cards of a removed group stay where they are. */
export function remove(canvas: Canvas, ids: ReadonlySet<string>): Canvas {
  return {
    ...canvas,
    nodes: canvas.nodes
      .filter(({ id }) => !ids.has(id))
      .map((node) => (node.groupId && ids.has(node.groupId) ? { ...node, groupId: null } : node)),
    edges: canvas.edges.filter(({ id, fromId, toId }) => !ids.has(id) && !ids.has(fromId) && !ids.has(toId)),
  };
}

export function connect(canvas: Canvas, fromId: string, toId: string): Canvas {
  if (fromId === toId || canvas.edges.some((edge) => edge.fromId === fromId && edge.toId === toId)) return canvas;
  return { ...canvas, edges: [...canvas.edges, { id: crypto.randomUUID(), fromId, toId, label: "" }] };
}

/** A frame around the chosen cards, or an empty one at `center`. A card leaves the group it was in. */
export function group(canvas: Canvas, ids: ReadonlySet<string>, center: Point): Canvas {
  const cards = canvas.nodes.filter(({ id, kind }) => ids.has(id) && kind !== "group");
  const id = crypto.randomUUID();
  const rect = cards.length > 0 ? around(cards) : { x: center.x - 200, y: center.y - 150, w: 400, h: 300 };
  const inside = new Set(cards.map((card) => card.id));
  const nodes = canvas.nodes.map((node) => (inside.has(node.id) ? { ...node, groupId: id } : node));
  return { ...canvas, nodes: [...nodes, { id, kind: "group", ...EMPTY, ...onBoard(rect) }] };
}

function around(cards: Rect[]): Rect {
  const x = Math.min(...cards.map((card) => card.x)) - GROUP_MARGIN;
  const y = Math.min(...cards.map((card) => card.y)) - GROUP_TITLE;
  const right = Math.max(...cards.map((card) => card.x + card.w)) + GROUP_MARGIN;
  const bottom = Math.max(...cards.map((card) => card.y + card.h)) + GROUP_MARGIN;
  return { x, y, w: right - x, h: bottom - y };
}

export function setColor(canvas: Canvas, ids: ReadonlySet<string>, color: CanvasColor | null): Canvas {
  return { ...canvas, nodes: canvas.nodes.map((node) => (ids.has(node.id) && node.color !== color ? { ...node, color } : node)) };
}

/** Null: the one of the theme. */
export function setBackground(canvas: Canvas, color: HexColor | null): Canvas {
  const background = color ?? undefined;
  return background === canvas.background ? canvas : { ...canvas, background };
}

/** The text of a card, the title of a group or the text of an arrow. */
export function setText(canvas: Canvas, id: string, text: string): Canvas {
  const node = canvas.nodes.find((item) => item.id === id);
  const edge = canvas.edges.find((item) => item.id === id);
  if ((node?.body ?? edge?.label ?? text) === text) return canvas;
  return {
    ...canvas,
    nodes: node ? canvas.nodes.map((item) => (item === node ? { ...item, body: text } : item)) : canvas.nodes,
    edges: edge ? canvas.edges.map((item) => (item === edge ? { ...item, label: text } : item)) : canvas.edges,
  };
}

/** New places and sizes. A card that moved by itself joins the group under it, or leaves its own. */
export function place(canvas: Canvas, rects: ReadonlyMap<string, Rect>): Canvas {
  const changed = new Set<string>();
  const nodes = canvas.nodes.map((node) => {
    const rect = rects.get(node.id);
    if (!rect || !differs(node, rect)) return node;
    changed.add(node.id);
    return { ...node, ...onBoard(rect) };
  });
  if (changed.size === 0) return canvas;
  return {
    ...canvas,
    nodes: nodes.map((node) => {
      if (node.kind === "group" || !changed.has(node.id) || (node.groupId && changed.has(node.groupId))) return node;
      const groupId = groupAt(nodes, node);
      return groupId === node.groupId ? node : { ...node, groupId };
    }),
  };
}

const differs = (a: Rect, b: Rect) => (["x", "y", "w", "h"] as const).some((key) => Math.abs(a[key] - b[key]) > 0.5);
const between = (value: number, least: number, most: number) => Math.min(most, Math.max(least, Math.round(value)));
const onBoard = ({ x, y, w, h }: Rect): Rect => ({
  x: between(x, -MAX_PLACE, MAX_PLACE),
  y: between(y, -MAX_PLACE, MAX_PLACE),
  w: between(w, 40, MAX_SIDE),
  h: between(h, 40, MAX_SIDE),
});

/** The last group drawn under the center of the card. */
function groupAt(nodes: CanvasNode[], card: Rect): string | null {
  const [x, y] = [card.x + card.w / 2, card.y + card.h / 2];
  const holds = (node: CanvasNode) => node.kind === "group" && x >= node.x && x <= node.x + node.w && y >= node.y && y <= node.y + node.h;
  return nodes.filter(holds).at(-1)?.id ?? null;
}

/** The highlights and notes of the book, now and any seen before, by id. */
export interface Shown {
  highlights: Map<string, Highlight>;
  notes: Map<string, BookNote>;
}

/**
 * A card whose highlight or note was deleted becomes a text with what it showed, as Rust
 * does on the disk. One never seen stays: the lists may still be loading.
 */
export function keepDeletedAsText(canvas: Canvas, now: Shown, seen: Shown): Canvas {
  const nodes = canvas.nodes.map((node): CanvasNode => {
    if (node.highlightId && !now.highlights.has(node.highlightId)) {
      const gone = seen.highlights.get(node.highlightId);
      if (!gone) return node;
      const body = gone.note === null ? gone.quote : `${gone.quote}\n\n${gone.note}`;
      return { ...node, kind: "text", highlightId: null, body, color: node.color ?? gone.color };
    }
    if (node.noteId && !now.notes.has(node.noteId)) {
      const gone = seen.notes.get(node.noteId);
      return gone ? { ...node, kind: "text", noteId: null, body: gone.body } : node;
    }
    return node;
  });
  return nodes.some((node, index) => node !== canvas.nodes[index]) ? { ...canvas, nodes } : canvas;
}

export function changesBetween(saved: Canvas, next: Canvas): CanvasChanges {
  const nodes = compare<CanvasNode>(saved.nodes, next.nodes);
  const edges = compare<CanvasEdge>(saved.edges, next.edges);
  const strokes = compare<CanvasStroke>(saved.strokes ?? [], next.strokes ?? []);
  // The AI may have moved them since `saved`: Rust keeps the place it has.
  const before = new Map(saved.nodes.filter(({ source }) => source === "ai").map((node) => [node.id, node]));
  const unmoved = nodes.changed.filter((node) => isSamePlace(before.get(node.id), node)).map(({ id }) => id);
  return {
    nodes: nodes.changed,
    edges: edges.changed,
    removedNodes: nodes.removed,
    removedEdges: edges.removed,
    ...(unmoved.length > 0 && { unmovedNodes: unmoved }),
    ...(strokes.changed.length > 0 && { strokes: strokes.changed }),
    ...(strokes.removed.length > 0 && { removedStrokes: strokes.removed }),
    ...(saved.background !== next.background && { background: next.background ?? null }),
  };
}

const isSamePlace = (a: CanvasNode | undefined, b: CanvasNode) => (["x", "y", "w", "h", "groupId"] as const).every((key) => a?.[key] === b[key]);

function compare<T extends { id: string }>(saved: T[], next: T[]) {
  const before = new Map(saved.map((item) => [item.id, item]));
  const changed = next.filter((item) => before.get(item.id) !== item);
  next.forEach(({ id }) => before.delete(id));
  return { changed, removed: [...before.keys()] };
}

export const isEmptyChange = ({ background, ...lists }: CanvasChanges) => background === undefined && Object.values(lists).every((list) => list.length === 0);
