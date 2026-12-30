import type { Canvas, CanvasEdge, CanvasNode } from "../contracts";
import { MAX_EDGES, MAX_NODES } from "./model";

// The AI writes on the board while the user does too. The disk has what the AI did; the
// screen has what the user did and is not saved yet. Nothing the user did is ever lost.

type Fields<T> = readonly (keyof T)[];
/** A card moves as a whole: half of each place would be neither. */
const PLACE: Fields<CanvasNode> = ["x", "y", "w", "h", "groupId"];
const CONTENT: Fields<CanvasNode> = ["kind", "highlightId", "noteId", "body", "color", "imageId", "shape", "source"];
const ARROW: Fields<CanvasEdge> = ["fromId", "toId", "label"];

/**
 * `mine` with what changed on the disk from `base` to `theirs`. Where both changed the same,
 * mine stays. What did not change is the same object, the canvas too: `changesBetween` tells
 * by that. The AI never draws nor paints the board, so strokes and background are mine.
 * When not all of it fits, the last things of the AI stay out and `onFull` hears of it.
 */
export function mergeCanvas(base: Canvas, mine: Canvas, theirs: Canvas, onFull?: () => void): Canvas {
  // What is new on the disk comes at the end: it is what the limit cuts.
  const cut = <T>(items: T[], most: number) => {
    if (items.length > most) onFull?.();
    return items.length > most ? items.slice(0, most) : items;
  };
  const nodes = cut(inGroupsThatExist(mergeItems(base.nodes, mine.nodes, theirs.nodes, mergeNode)), MAX_NODES);
  const ids = new Set(nodes.map(({ id }) => id));
  const linked = mergeItems(base.edges, mine.edges, newArrows(mine.edges, theirs.edges), mergeEdge).filter(({ fromId, toId }) => ids.has(fromId) && ids.has(toId));
  const edges = cut(linked, MAX_EDGES);
  return sameItems(nodes, mine.nodes) && sameItems(edges, mine.edges) ? mine : { ...mine, nodes, edges };
}

/** Without the ones that only repeat an arrow of mine. */
function newArrows(mine: CanvasEdge[], theirs: CanvasEdge[]): CanvasEdge[] {
  const ends = ({ fromId, toId }: CanvasEdge) => `${fromId} ${toId}`;
  const [here, drawn] = [new Set(mine.map(({ id }) => id)), new Set(mine.map(ends))];
  return theirs.filter((edge) => here.has(edge.id) || !drawn.has(ends(edge)));
}

/** Mine first, in my order; then what is new on the disk. */
function mergeItems<T extends { id: string }>(base: T[], mine: T[], theirs: T[], merge: (base: T, mine: T, theirs: T) => T): T[] {
  const [before, disk, here] = [byId(base), byId(theirs), new Set(mine.map(({ id }) => id))];
  const kept = mine.flatMap((item) => {
    const [old, now] = [before.get(item.id), disk.get(item.id)];
    if (old && now) return [merge(old, item, now)];
    // Gone from the disk, and I did not touch it.
    return old === item ? [] : [item];
  });
  // What was there and I do not have, I deleted.
  return [...kept, ...theirs.filter(({ id }) => !here.has(id) && !before.has(id))];
}

function mergeNode(base: CanvasNode, mine: CanvasNode, theirs: CanvasNode): CanvasNode {
  const moved = !(same(base, theirs, PLACE) && sameAiPlace(base, theirs)) && same(base, mine, PLACE);
  const rewritten = !(same(base, theirs, CONTENT) && samePlaceInBook(base, theirs)) && same(base, mine, CONTENT);
  if (!moved && !rewritten) return mine;
  if (mine === base) return theirs;
  const [where, what] = [moved ? theirs : mine, rewritten ? theirs : mine];
  const { x, y, w, h, groupId, aiPlace } = where;
  return { ...what, x, y, w, h, groupId, aiPlace };
}

const mergeEdge = (base: CanvasEdge, mine: CanvasEdge, theirs: CanvasEdge) => (!same(base, theirs, ARROW) && same(base, mine, ARROW) ? theirs : mine);

function inGroupsThatExist(nodes: CanvasNode[]): CanvasNode[] {
  const groups = new Set(nodes.filter(({ kind }) => kind === "group").map(({ id }) => id));
  return nodes.map((node) => (node.groupId && !groups.has(node.groupId) ? { ...node, groupId: null } : node));
}

const same = <T>(a: T, b: T, fields: Fields<T>) => a === b || fields.every((field) => a[field] === b[field]);
/** Rust names the chapter and the page again each time: only where it is counts. */
const samePlaceInBook = (a: CanvasNode, b: CanvasNode) => a.place?.segment === b.place?.segment && a.place?.offset === b.place?.offset;
const sameAiPlace = ({ aiPlace: a }: CanvasNode, { aiPlace: b }: CanvasNode) => a?.x === b?.x && a?.y === b?.y && a?.w === b?.w && a?.h === b?.h;
const sameItems = <T>(a: T[], b: T[]) => a.length === b.length && a.every((item, index) => item === b[index]);
const byId = <T extends { id: string }>(items: T[]) => new Map(items.map((item) => [item.id, item]));
