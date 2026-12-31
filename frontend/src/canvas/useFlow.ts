import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { BookNote, Canvas, CanvasNode, Highlight } from "../contracts";
import type { Messages } from "../i18n";
import { type FlowEdge, flowEdges, type FlowNode, flowNodes } from "./flow";
import { SHAPES } from "./InsertTools";
import type { Shown } from "./model";
import { hexOf } from "./paint";

/** On the map, a card has its color; a group is under them. */
export function mapColor(node: CanvasNode, shown: Highlight | BookNote | null | undefined): string {
  const color = node.color ?? (shown && "color" in shown ? shown.color : null);
  if (node.kind === "group") return "var(--border)";
  return color ? hexOf(color) : "";
}

/** What the library draws follows the canvas; in between, a drag changes only what is drawn. */
export function useFlow(canvas: Canvas, shown: Shown, t: Messages) {
  type Flow = { nodes: FlowNode[]; edges: FlowEdge[] };
  const follow = (old: Flow): Flow => ({
    nodes: flowNodes(canvas, shown, old.nodes, (node, item) => {
      const text = item ? ("quote" in item ? item.quote : item.body) : node.body;
      const kind = { highlight: t.highlight, note: t.note, text: t.textCard, group: t.group, page: t.pageCard, image: t.imageCard, shape: t[SHAPES.find(({ value }) => value === node.shape)?.name ?? "insertShape"] }[node.kind];
      return text ? `${kind}: ${text.slice(0, 120)}` : kind;
    }),
    edges: flowEdges(canvas, old.edges, ({ label }) => (label ? `${t.arrow}: ${label}` : t.arrow)),
  });
  const [flow, setFlow] = useState<Flow>(() => follow({ nodes: [], edges: [] }));
  // Two changes may come before the screen is drawn again: the second needs the first.
  const latest = useRef(flow);
  /** Returns what was there before. */
  const updateFlow = useCallback((next: (old: Flow) => Flow): Flow => {
    const before = latest.current;
    latest.current = next(before);
    setFlow(latest.current);
    return before;
  }, []);
  const following = useRef(follow);
  following.current = follow;
  useLayoutEffect(() => {
    updateFlow(following.current);
  }, [canvas, shown, t, updateFlow]);
  return { flow, updateFlow };
}
