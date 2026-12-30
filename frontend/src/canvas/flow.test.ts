import { expect, it } from "vitest";
import { board, textCard } from "./fixtures";
import { flowNodes, movedRects, rectsOf } from "./flow";
import { place } from "./model";

const none = { highlights: new Map(), notes: new Map() };

it("leaves a card in the hand of the user where it is, though the AI changes the board", () => {
  const saved = board([textCard(1), textCard(2)]);
  const drawn = flowNodes(saved, none, [], () => "");
  const dragged = drawn.map((node, index) => (index === 0 ? { ...node, position: { x: 700, y: 70 }, dragging: true } : node));
  const arranged = board([textCard(1, { x: 5_000 }), textCard(2, { x: 9_000 }), textCard(3)]);
  const rects = rectsOf(flowNodes(arranged, none, dragged, () => ""));
  expect([...rects.values()].map(({ x, y }) => [x, y])).toEqual([
    [700, 70],
    [9_000, 0],
    [900, 0],
  ]);
});

it("drops only the cards of the gesture, though the AI has just moved the others", () => {
  const group = textCard(4, { kind: "group", x: 2_000, w: 500, h: 400 });
  const drawn = flowNodes(board([textCard(1), textCard(2), group, textCard(5, { x: 2_100, groupId: group.id })]), none, [], () => "");
  // The screen still shows the board of before.
  const now = board([textCard(1), textCard(2, { x: 9_000 }), group, textCard(5, { x: 2_100, groupId: group.id })]);
  const drop = (id: string, x: number) => {
    const nodes = drawn.map((node) => (node.id === id ? { ...node, position: { ...node.position, x } } : node));
    return place(now, movedRects(nodes, new Set([id]))).nodes.map((node) => node.x);
  };
  expect(drop(textCard(1).id, 700)).toEqual([700, 9_000, 2_000, 2_100]);
  // A group takes its cards along.
  expect(drop(group.id, 3_000)).toEqual([300, 9_000, 3_000, 3_100]);
});
