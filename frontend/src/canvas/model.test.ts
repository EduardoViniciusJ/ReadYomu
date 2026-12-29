import { describe, expect, it } from "vitest";
import type { Canvas } from "../contracts";
import { boardWidth, boardWidthAfterKey } from "./boardWidth";
import { board, highlight, highlightCard, textCard, uuid, wholeBookNote } from "./fixtures";
import { facingSides, flowNodes, rectsOf } from "./flow";
import { MAX_STEPS, redo, startHistory, step, undo } from "./history";
import { add, changesBetween, connect, group, isEmptyChange, isFull, keepDeletedAsText, newCard, place, remove, setBackground, setColor, setText, type Shown } from "./model";

const ids = (...n: number[]) => new Set(n.map(uuid));
const only = <T>(list: T[]): T => {
  expect(list).toHaveLength(1);
  return list[0] as T;
};
const find = (canvas: Canvas, n: number) => canvas.nodes.find(({ id }) => id === uuid(n));

describe("cards", () => {
  it("shows a highlight without a copy of its text", () => {
    const card = newCard({ kind: "highlight", id: uuid(9) }, { x: 0, y: 0 }, "O texto");
    expect(card).toMatchObject({ kind: "highlight", highlightId: uuid(9), noteId: null, body: "", color: null });
    expect(card.x + card.w / 2).toBe(0);
  });

  it("removes the arrows of a removed card", () => {
    const canvas = connect(board([textCard(1), textCard(2)]), uuid(1), uuid(2));
    expect(remove(canvas, ids(1))).toEqual({ nodes: [textCard(2)], edges: [] });
  });

  it("never connects a card to itself, or twice the same way", () => {
    const canvas = connect(board([textCard(1), textCard(2)]), uuid(1), uuid(2));
    expect(connect(canvas, uuid(1), uuid(1))).toBe(canvas);
    expect(connect(canvas, uuid(1), uuid(2))).toBe(canvas);
    expect(connect(canvas, uuid(2), uuid(1)).edges).toHaveLength(2);
  });

  it("knows when the board is full", () => {
    const nodes = Array.from({ length: 2_000 }, (_, n) => textCard(n));
    expect(isFull(board(nodes))).toBe(false);
    expect(isFull(board([...nodes, textCard(2_000)]))).toBe(true);
  });

  it("leaves what did not change as the same object", () => {
    const canvas = board([textCard(1), textCard(2)]);
    expect(setText(canvas, uuid(1), "Texto 1")).toBe(canvas);
    expect(setColor(canvas, ids(1), "blue").nodes[1]).toBe(canvas.nodes[1]);
  });
});

describe("groups", () => {
  it("goes around the chosen cards, which stay where they are", () => {
    const canvas = group(board([textCard(1), textCard(2), textCard(5)]), ids(1, 2), { x: 0, y: 0 });
    const frame = only(canvas.nodes.filter(({ kind }) => kind === "group"));
    expect(frame).toMatchObject({ x: 276, y: -40, w: 548, h: 164 });
    expect(find(canvas, 1)).toEqual(textCard(1, { groupId: frame.id }));
    expect(find(canvas, 5)?.groupId).toBeNull();
  });

  it("lets the cards go when it is removed", () => {
    const frame = textCard(9, { kind: "group", x: 0, w: 600, h: 300 });
    const canvas = remove(board([frame, textCard(1, { groupId: uuid(9) })]), ids(9));
    expect(canvas.nodes).toEqual([textCard(1)]);
  });

  it("takes in a card dropped inside, and lets out one dragged away", () => {
    const frame = textCard(9, { kind: "group", x: 0, w: 600, h: 300 });
    const canvas = board([frame, textCard(5)]);
    const inside = place(canvas, new Map([[uuid(5), { x: 100, y: 50, w: 200, h: 100 }]]));
    expect(find(inside, 5)).toMatchObject({ x: 100, y: 50, groupId: uuid(9) });
    const outside = place(inside, new Map([[uuid(5), { x: 2_000, y: 50, w: 200, h: 100 }]]));
    expect(find(outside, 5)?.groupId).toBeNull();
    expect(only(add(board([frame]), textCard(1)).nodes.slice(1)).groupId).toBe(uuid(9));
  });

  it("keeps its cards when it moves with them over another group", () => {
    const [a, b] = [textCard(8, { kind: "group", x: 0, w: 400, h: 300 }), textCard(9, { kind: "group", x: 1_000, w: 400, h: 300 })];
    const card = textCard(1, { x: 20, y: 40, groupId: uuid(8) });
    const moved = place(board([a, b, card]), new Map([[uuid(8), { ...a, x: 1_000 }], [uuid(1), { ...card, x: 1_020 }]]));
    expect(find(moved, 1)).toMatchObject({ x: 1_020, groupId: uuid(8) });
  });

  it("is drawn before its cards, which count from its corner, and reads the same places back", () => {
    const frame = textCard(9, { kind: "group", x: 100, y: 200, w: 600, h: 300 });
    const canvas = board([textCard(1, { x: 150, y: 260, groupId: uuid(9) }), frame]);
    const nodes = flowNodes(canvas, { highlights: new Map(), notes: new Map() }, [], () => "");
    expect(nodes.map(({ id, position, parentId }) => [id, position, parentId])).toEqual([
      [uuid(9), { x: 100, y: 200 }, undefined],
      [uuid(1), { x: 50, y: 60 }, uuid(9)],
    ]);
    expect(place(canvas, rectsOf(nodes))).toBe(canvas);
  });
});

describe("places", () => {
  it("stays inside the limits of the disk", () => {
    const moved = place(board([textCard(1)]), new Map([[uuid(1), { x: 5e6, y: -5e6, w: 5, h: 50_000.4 }]]));
    expect(find(moved, 1)).toMatchObject({ x: 1_000_000, y: -1_000_000, w: 40, h: 10_000 });
  });

  it("joins the sides that face each other", () => {
    const at = (x: number, y: number) => ({ x, y, w: 200, h: 100 });
    expect(facingSides(at(0, 0), at(500, 20))).toEqual(["right", "left"]);
    expect(facingSides(at(0, 0), at(-500, 20))).toEqual(["left", "right"]);
    expect(facingSides(at(0, 0), at(20, 400))).toEqual(["bottom", "top"]);
    expect(facingSides(at(0, 0), at(20, -400))).toEqual(["top", "bottom"]);
  });

  it("keeps room for the book and for the board", () => {
    expect(boardWidth(null, 1_200)).toBe(600);
    expect(boardWidth(5_000, 1_200)).toBe(800);
    expect(boardWidth(10, 1_200)).toBe(320);
    // The second side of the book keeps as much as the first.
    expect(boardWidth(10, 1_200, 400)).toBe(400);
    expect(boardWidthAfterKey("Home", 600, 1_200, 400)).toBe(400);
    expect(boardWidthAfterKey("ArrowLeft", 600, 1_200)).toBe(620);
    expect(boardWidthAfterKey("a", 600, 1_200)).toBeNull();
  });
});

describe("what was deleted in the book", () => {
  const lists = (highlights: ReturnType<typeof highlight>[], notes: ReturnType<typeof wholeBookNote>[] = []): Shown => ({
    highlights: new Map(highlights.map((item) => [item.id, item])),
    notes: new Map(notes.map((item) => [item.id, item])),
  });
  const seen = lists([highlight("h1", { note: "Por quê?" })], [wholeBookNote("n1", "Uma nota")]);
  const canvas = board([highlightCard(1, "h1"), textCard(2, { kind: "note", noteId: "n1", body: "" })]);

  it("stays on the board as text, with the color and the place", () => {
    expect(keepDeletedAsText(canvas, lists([]), seen).nodes).toEqual([
      textCard(1, { body: "Trecho h1\n\nPor quê?", color: "green" }),
      textCard(2, { body: "Uma nota" }),
    ]);
  });

  it("does not touch the cards while the lists load", () => {
    expect(keepDeletedAsText(canvas, lists([]), lists([]))).toBe(canvas);
    expect(keepDeletedAsText(canvas, seen, seen)).toBe(canvas);
  });
});

describe("what goes to the disk", () => {
  it("is only what changed", () => {
    const saved = connect(board([textCard(1), textCard(2), textCard(3)]), uuid(1), uuid(2));
    expect(isEmptyChange(changesBetween(saved, saved))).toBe(true);
    const next = add(remove(setText(saved, uuid(3), "Outro"), ids(1)), textCard(4));
    expect(changesBetween(saved, next)).toEqual({
      nodes: [textCard(3, { body: "Outro" }), textCard(4)],
      edges: [],
      removedNodes: [uuid(1)],
      removedEdges: [saved.edges[0]?.id],
    });
  });
});

describe("the background of the board", () => {
  const plain = board([textCard(1)]);
  const blue = setBackground(plain, "#1e2a3b");

  it("goes to the disk only when it changes", () => {
    expect(setBackground(blue, "#1e2a3b")).toBe(blue);
    expect(isEmptyChange(changesBetween(plain, blue))).toBe(false);
    expect(changesBetween(plain, blue)).toEqual({ nodes: [], edges: [], removedNodes: [], removedEdges: [], background: "#1e2a3b" });
    expect(changesBetween(blue, setBackground(blue, null)).background).toBeNull();
    expect("background" in changesBetween(blue, setText(blue, uuid(1), "Outro"))).toBe(false);
  });

  it("stays when cards change", () => {
    expect(setText(blue, uuid(1), "Outro").background).toBe("#1e2a3b");
    expect(remove(blue, ids(1)).background).toBe("#1e2a3b");
    expect(group(blue, ids(1), { x: 0, y: 0 }).background).toBe("#1e2a3b");
  });
});

describe("undo", () => {
  it("goes back and forth, and a new step ends what was undone", () => {
    const two = step(step(startHistory("a"), "b"), "c");
    expect(undo(two).now).toBe("b");
    expect(redo(undo(two)).now).toBe("c");
    expect(redo(step(undo(two), "d")).now).toBe("d");
    expect(undo(startHistory("a")).now).toBe("a");
  });

  it("counts steps in a row with the same mark as one", () => {
    const typed = step(step(step(startHistory("a"), "b"), "c", "typing"), "d", "typing");
    expect(undo(typed).now).toBe("b");
    // After an undo, the same mark is a new step.
    expect(undo(step(undo(typed), "e", "typing")).now).toBe("b");
  });

  it("keeps the last 100", () => {
    let history = startHistory(0);
    for (let n = 1; n <= 150; n++) history = step(history, n);
    for (let n = 0; n < 200; n++) history = undo(history);
    expect(history.now).toBe(150 - MAX_STEPS);
  });
});

describe("the edge of the board", () => {
  const onBoard = ({ nodes }: Canvas) => nodes.every(({ x, y }) => Math.abs(x) <= 1_000_000 && Math.abs(y) <= 1_000_000);

  it("keeps a group around cards at the edge on the board", () => {
    const canvas = group(board([textCard(1, { x: -1_000_000, y: -1_000_000 })]), ids(1), { x: 0, y: 0 });
    expect(canvas.nodes).toHaveLength(2);
    expect(onBoard(canvas)).toBe(true);
  });

  it("keeps an empty group and a new card on the board", () => {
    const far = { x: 1_005_000, y: -1_005_000 };
    expect(onBoard(group(board([]), ids(), far))).toBe(true);
    expect(onBoard(add(board([]), newCard(null, far)))).toBe(true);
  });
});
