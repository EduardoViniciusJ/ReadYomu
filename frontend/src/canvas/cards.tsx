import {
  BaseEdge,
  type EdgeProps,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  type InternalNode,
  type NodeProps,
  NodeResizer,
  Position,
  useInternalNode,
} from "@xyflow/react";
import { TriangleAlertIcon } from "lucide-react";
import { createContext, type FocusEvent, type KeyboardEvent, useContext, useState } from "react";
import { Badge } from "../components/ui/badge";
import type { BookFormat, BookNote, CanvasNode, HexColor, Highlight } from "../contracts";
import type { Messages } from "../i18n";
import { pageName, type Placed, placeOf, where } from "../reader/annotations/NotesPanel";
import { facingSides, type FlowEdge, type FlowNode, middleOf, type Side } from "./flow";
import { MAX_CARD_TEXT, MAX_LABEL, MAX_SIDE, MIN_CARD, type Rect } from "./model";
import { cardPaint, groupPaint } from "./paint";
import type { Pictures } from "./pictures";

export interface BoardActions {
  t: Messages;
  format: BookFormat;
  /** The card, group or arrow whose text is being written. */
  editing: string | null;
  /** Of the board; missing: the one of the theme. */
  background: HexColor | undefined;
  onEdit(id: string | null): void;
  onText(id: string, text: string, mark: string): void;
  onGoTo(node: CanvasNode): void;
  pictures: Pictures;
}

export const Actions = createContext<BoardActions | null>(null);

export function useActions(): BoardActions {
  const actions = useContext(Actions);
  if (!actions) throw new Error("outside the board");
  return actions;
}

const SIDES = { left: Position.Left, right: Position.Right, top: Position.Top, bottom: Position.Bottom } satisfies Record<Side, Position>;

/** Where an arrow is pulled from and dropped, at any side. */
export const points = Object.entries(SIDES).map(([side, position]) => <Handle key={side} id={side} type="source" position={position} />);

export function Resizer({ visible, sameShape = false }: { visible: boolean; sameShape?: boolean }) {
  return <NodeResizer isVisible={visible} keepAspectRatio={sameShape} minWidth={MIN_CARD.w} minHeight={MIN_CARD.h} maxWidth={MAX_SIDE} maxHeight={MAX_SIDE} />;
}

export function Card({ id, data: { node, shown }, selected }: NodeProps<FlowNode>) {
  const { t, editing, onText, onEdit } = useActions();
  const quote = node.kind === "highlight" ? (shown as Highlight | null)?.quote : undefined;
  const note = node.kind === "highlight" ? (shown as Highlight | null)?.note : (shown as BookNote | null)?.body;
  const color = node.color ?? (node.kind === "highlight" ? (shown as Highlight | null)?.color : null);
  return (
    <>
      <Resizer visible={selected} />
      <div className={`canvas-card ${color ? "canvas-paint" : ""}`} style={cardPaint(color)} data-color={color ?? undefined}>
        {node.kind === "text" && editing === id ? (
          <Field label={t.textCard} text={node.body} onText={(text, mark) => onText(id, text, mark)} onDone={() => onEdit(null)} lines />
        ) : (
          // A wheel over a card zooms the board, unless the card is selected: then its text scrolls.
          <div className={`min-h-0 flex-1 ${selected ? "nowheel overflow-y-auto" : "overflow-hidden"}`}>
            {quote && <p className="font-serif whitespace-pre-line wrap-anywhere">{quote}</p>}
            {note && <p className={`whitespace-pre-line wrap-anywhere ${quote ? "mt-1 text-muted-foreground" : ""}`}>{note}</p>}
            {node.kind === "text" && <p className={`whitespace-pre-line wrap-anywhere ${node.body ? "" : "text-muted-foreground"}`}>{node.body || <span data-hint>{t.textCardHint}</span>}</p>}
          </div>
        )}
        {shown && <Passage node={node} at={shown} lost={"orphan" in shown && shown.orphan} />}
        {(node.source === "ai" || node.place) && (
          <div className="flex min-w-0 shrink-0 items-center gap-1.5">
            {node.source === "ai" && <Badge title={t.madeByAi}>{t.madeByAiShort}</Badge>}
            {node.place && <Passage node={node} at={node.place} />}
          </div>
        )}
      </div>
      {points}
    </>
  );
}

/** The chapter and the page: a click goes there. */
export function Passage({ node, at, lost = false }: { node: CanvasNode; at: Placed; lost?: boolean }) {
  const { t, format, onGoTo } = useActions();
  const text = where(at, format, t);
  const page = pageName(at, format, t);
  return (
    <div className="min-w-0 text-xs text-muted-foreground">
      {placeOf(at) ? (
        <button type="button" className="nodrag nopan flex max-w-full cursor-pointer gap-1 underline-offset-2 hover:underline" title={t.goToPassage} onClick={() => onGoTo(node)}>
          {/* A long chapter is cut, never the page after it. */}
          <span className="truncate">{(page && at.chapter) || text || t.goToPassage}</span>
          {page && at.chapter && (
            <>
              {" "}
              <span className="shrink-0">{`· ${page}`}</span>
            </>
          )}
        </button>
      ) : (
        <p>{text}</p>
      )}
      {lost && (
        <p role="note" className="flex items-center gap-1">
          <TriangleAlertIcon className="size-3" />
          {t.textNotFound}
        </p>
      )}
    </div>
  );
}

export function Frame({ id, data: { node }, selected }: NodeProps<FlowNode>) {
  const { t, editing, background, onText, onEdit } = useActions();
  const paint = groupPaint(node.color, background);
  return (
    <>
      <Resizer visible={selected} />
      <div className={`canvas-frame ${paint ? "canvas-paint" : ""}`} style={paint} data-color={node.color ?? undefined}>
        {editing === id ? (
          <Field label={t.groupTitle} text={node.body} onText={(text, mark) => onText(id, text, mark)} onDone={() => onEdit(null)} />
        ) : (
          <p className={`truncate text-sm font-medium ${node.body ? "" : "text-muted-foreground"}`}>{node.body || t.group}</p>
        )}
      </div>
      {points}
    </>
  );
}

export function Arrow({ id, source, target, data, markerEnd, selected }: EdgeProps<FlowEdge>) {
  const { t, editing, onText, onEdit } = useActions();
  const from = useInternalNode<FlowNode>(source);
  const to = useInternalNode<FlowNode>(target);
  if (!from || !to || !data) return null;
  const [fromRect, toRect] = [rectOf(from), rectOf(to)];
  const [start, end] = facingSides(fromRect, toRect);
  const [a, b] = [middleOf(fromRect, start), middleOf(toRect, end)];
  const [path, x, y] = getBezierPath({
    sourceX: a.x,
    sourceY: a.y,
    sourcePosition: SIDES[start],
    targetX: b.x,
    targetY: b.y,
    targetPosition: SIDES[end],
  });
  const { label } = data.edge;
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} interactionWidth={24} />
      {(label || editing === id) && (
        <EdgeLabelRenderer>
          <div
            className={`canvas-label nodrag nopan ${selected ? "font-medium" : ""}`}
            style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
            onDoubleClick={() => onEdit(id)}
          >
            {editing === id ? <Field label={t.arrowText} text={label} onText={(text, mark) => onText(id, text, mark)} onDone={() => onEdit(null)} /> : label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const rectOf = ({ internals, measured, width, height }: InternalNode<FlowNode>): Rect => ({
  ...internals.positionAbsolute,
  w: measured.width ?? width ?? 0,
  h: measured.height ?? height ?? 0,
});

interface FieldProps {
  label: string;
  text: string;
  /** What is typed goes to the board at once; the same `mark` makes it one step to undo. */
  onText(text: string, mark: string): void;
  onDone(): void;
  lines?: boolean;
}

export function Field({ label, text, onText, onDone, lines = false }: FieldProps) {
  const [mark] = useState(() => crypto.randomUUID());
  const props = {
    autoFocus: true,
    "aria-label": label,
    defaultValue: text,
    onFocus: (event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => event.currentTarget.select(),
    onBlur: onDone,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key !== "Escape" && !(event.key === "Enter" && (!lines || event.ctrlKey))) return;
      event.preventDefault();
      onDone();
    },
  };
  if (lines) {
    return <textarea {...props} maxLength={MAX_CARD_TEXT} className="nodrag nopan nowheel canvas-field flex-1" onChange={(event) => onText(event.target.value, mark)} />;
  }
  return <input {...props} maxLength={MAX_LABEL} className="nodrag nopan canvas-field" onChange={(event) => onText(event.target.value, mark)} />;
}
