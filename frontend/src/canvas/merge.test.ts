import { describe, expect, it } from "vitest";
import type { Canvas, CanvasEdge, CanvasNode } from "../contracts";
import { board, stroke, textCard, uuid } from "./fixtures";
import { mergeCanvas } from "./merge";
import { changesBetween, isEmptyChange } from "./model";

const arrow = (n: number, from: number, to: number): CanvasEdge => ({ id: uuid(500 + n), fromId: uuid(from), toId: uuid(to), label: "" });
const ofAi = (n: number, more: Partial<CanvasNode> = {}) => textCard(n, { source: "ai", ...more });
/** As Rust gives it: the same values, other objects. */
const fromDisk = (canvas: Canvas): Canvas => structuredClone(canvas);

/** What the saver does: the disk as it is now, and mine on top of it. */
function merge(base: Canvas, mine: Canvas, disk: Canvas) {
  const saved = mergeCanvas(base, base, fromDisk(disk));
  const merged = mergeCanvas(base, mine, saved);
  return { saved, merged, toSave: changesBetween(saved, merged) };
}

const base = board([textCard(1), ofAi(2), textCard(3)], [arrow(1, 1, 2)]);

describe("what the AI did and what the user did together", () => {
  it("is the very same board when the disk did not change", () => {
    const place = { segment: 1, offset: 2, anchor: { cfi: "epubcfi(/6)" }, chapter: null, page: null };
    const old = board([textCard(1, { place }), textCard(2)], [arrow(1, 1, 2)]);
    // Rust gives the name of the chapter, which the screen may not have.
    const disk = fromDisk(board([textCard(1, { place: { ...place, chapter: "Um" } }), textCard(2)], [arrow(1, 1, 2)]));
    expect(mergeCanvas(old, old, disk)).toBe(old);
    // Nor when it only has them in another order.
    expect(mergeCanvas(old, old, { ...disk, nodes: [...disk.nodes].reverse() })).toBe(old);
  });

  it("gets the new cards and arrows, with nothing to save back", () => {
    const disk = board([...base.nodes, ofAi(4)], [...base.edges, arrow(2, 1, 4)]);
    const { merged, toSave } = merge(base, base, disk);
    expect(merged).toEqual(disk);
    expect(merged.nodes[0]).toBe(base.nodes[0]);
    expect(isEmptyChange(toSave)).toBe(true);
  });

  it("keeps every change of the user and saves only them", () => {
    const mine: Canvas = {
      nodes: [textCard(1, { body: "Meu" }), ofAi(2), textCard(5)],
      edges: [arrow(1, 1, 2), arrow(3, 5, 1)],
      strokes: [stroke(1)],
      background: "#101010",
    };
    mine.nodes[1] = base.nodes[1] as CanvasNode;
    mine.edges[0] = base.edges[0] as CanvasEdge;
    const disk = board([...base.nodes, ofAi(4)], [...base.edges, arrow(2, 1, 4)]);
    const { merged, toSave } = merge(base, mine, disk);
    expect(merged.nodes.map(({ id }) => id)).toEqual([1, 2, 5, 4].map(uuid));
    expect(merged.nodes[0]?.body).toBe("Meu");
    expect(toSave).toEqual({
      nodes: [textCard(1, { body: "Meu" }), textCard(5)],
      edges: [arrow(3, 5, 1)],
      removedNodes: [uuid(3)],
      removedEdges: [],
      strokes: [stroke(1)],
      background: "#101010",
    });
  });

  it("moves the card the AI arranged, with the text the user is writing on it", () => {
    const mine = board([base.nodes[0] as CanvasNode, ofAi(2, { body: "Meu" }), base.nodes[2] as CanvasNode], base.edges);
    const disk = board([textCard(1), ofAi(2, { x: 9_000, y: 50 }), textCard(3)], base.edges);
    const { merged, toSave } = merge(base, mine, disk);
    expect(merged.nodes[1]).toEqual(ofAi(2, { body: "Meu", x: 9_000, y: 50 }));
    expect(toSave.nodes).toEqual([merged.nodes[1]]);
  });

  it("leaves a card where the user put it, though the AI moved it too", () => {
    const mine = board([base.nodes[0] as CanvasNode, ofAi(2, { x: 77 }), base.nodes[2] as CanvasNode], base.edges);
    const disk = board([textCard(1), ofAi(2, { x: 9_000, y: 50 }), textCard(3)], base.edges);
    const { merged, toSave } = merge(base, mine, disk);
    expect(merged.nodes[1]).toEqual(ofAi(2, { x: 77 }));
    expect(toSave.nodes).toEqual([ofAi(2, { x: 77 })]);
  });

  it("does not bring back what the user deleted, nor an arrow to it", () => {
    const mine = board([base.nodes[1] as CanvasNode], []);
    const disk = board([...base.nodes, ofAi(4)], [...base.edges, arrow(2, 1, 4)]);
    const { merged, toSave } = merge(base, mine, disk);
    expect(merged.nodes.map(({ id }) => id)).toEqual([uuid(2), uuid(4)]);
    expect(merged.edges).toEqual([]);
    expect(toSave.removedNodes).toEqual([uuid(1), uuid(3)]);
  });

  it("drops what is gone from the disk, but not what the user changed or grouped", () => {
    const group = textCard(9, { kind: "group" });
    const old = board([group, textCard(1, { groupId: group.id }), textCard(2)]);
    const mine = board([group, old.nodes[1] as CanvasNode, textCard(2, { body: "Meu" })]);
    const { merged } = merge(old, mine, board([textCard(1)]));
    expect(merged.nodes).toEqual([textCard(1), textCard(2, { body: "Meu" })]);
  });
});

describe("the review of T40", () => {
  const many = (from: number, count: number) => Array.from({ length: count }, (_, n) => textCard(from + n));

  it("leaves out what the AI has just made before anything of the user, when not all of it fits", () => {
    const old = board(many(1, 1_997));
    const mine = board([...old.nodes, textCard(5_001), textCard(5_002)]);
    const disk = board([...old.nodes, ofAi(6_001), ofAi(6_002), ofAi(6_003)], [arrow(1, 6_001, 6_002), arrow(2, 1, 6_001)]);
    const { merged, toSave } = merge(old, mine, disk);
    expect(merged.nodes).toHaveLength(2_000);
    expect(merged.nodes.slice(-3).map(({ id }) => id)).toEqual([5_001, 5_002, 6_001].map(uuid));
    expect(merged.edges).toEqual([arrow(2, 1, 6_001)]);
    expect(toSave.removedNodes).toEqual([6_002, 6_003].map(uuid));
  });

  it("does the same with the arrows", () => {
    const nodes = many(1, 100);
    const pairs = Array.from({ length: 4_001 }, (_, n): [number, number] => [1 + Math.floor(n / 99), 1 + ((Math.floor(n / 99) + 1 + (n % 99)) % 100)]);
    const arrows = pairs.map(([from, to], n) => arrow(n, from, to));
    const old = board(nodes, arrows.slice(0, 3_999));
    const mine = board(nodes, arrows.slice(0, 4_000));
    const { merged } = merge(old, mine, board(nodes, [...old.edges, arrows[4_000] as CanvasEdge]));
    expect(merged.edges).toHaveLength(4_000);
    expect(merged.edges.at(-1)).toEqual(arrows[3_999]);
  });

  it("keeps the arrow of the user when the AI made the same one", () => {
    const old = board([textCard(1), textCard(2)]);
    const mine = board(old.nodes, [{ ...arrow(1, 1, 2), label: "minha" }]);
    const { merged, toSave } = merge(old, mine, board(old.nodes, [arrow(2, 1, 2), arrow(3, 2, 1)]));
    expect(merged.edges).toEqual([{ ...arrow(1, 1, 2), label: "minha" }, arrow(3, 2, 1)]);
    expect(toSave.removedEdges).toEqual([arrow(2, 1, 2).id]);
  });

  it("says which cards of the AI the user wrote on and did not move", () => {
    const place = { x: 600, y: 0, w: 200, h: 100 };
    const old = board([textCard(1), ofAi(2, { aiPlace: place }), ofAi(3), ofAi(4)]);
    const next = board([textCard(1, { body: "a" }), ofAi(2, { aiPlace: place, body: "a" }), ofAi(3, { body: "a", x: 1 }), ofAi(4, { groupId: uuid(9) }), ofAi(5)]);
    expect(changesBetween(old, next).unmovedNodes).toEqual([uuid(2)]);
  });

  it("takes where the AI put a card together with its place", () => {
    const [was, is] = [
      { x: 600, y: 0, w: 200, h: 100 },
      { x: 9_000, y: 50, w: 200, h: 100 },
    ];
    const old = board([ofAi(2, { aiPlace: was })]);
    const disk = board([ofAi(2, { ...is, aiPlace: is })]);
    expect(merge(old, board([ofAi(2, { aiPlace: was, body: "Meu" })]), disk).merged.nodes).toEqual([ofAi(2, { ...is, aiPlace: is, body: "Meu" })]);
    expect(merge(old, old, disk).toSave.nodes).toEqual([]);
    // The same values in another object are no change.
    expect(mergeCanvas(old, old, fromDisk(old))).toBe(old);
  });
});
