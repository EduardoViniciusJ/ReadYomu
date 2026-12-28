import {
  Background,
  ConnectionMode,
  ControlButton,
  Controls,
  type EdgeChangeset,
  getViewportForBounds,
  MiniMap,
  type NodeChangeset,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  ViewportPortal,
} from "@xyflow/react";
import { MaximizeIcon } from "lucide-react";
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { BookFormat, BookNote, Canvas, CanvasNode, CanvasStroke, Highlight } from "../contracts";
import type { Messages } from "../i18n";
import { CANVAS_KEYS, pressed, REDO_WITH_Y } from "../keys";
import { placeOf } from "../reader/annotations/NotesPanel";
import { LinkDialog, webLink } from "../reader/LinkDialog";
import type { BookPlace } from "../reader/types";
import { type BoardTool, useBrushes } from "./brushes";
import { Actions, type BoardActions, Arrow, Card, Frame } from "./cards";
import { holdBook } from "./dragCard";
import { DrawingTools } from "./DrawingTools";
import { type FlowEdge, flowEdges, type FlowNode, flowNodes, rectsOf } from "./flow";
import { add, type CardSource, connect, group, newCard, place, type Point, remove, setBackground, setColor, setText, type Shown } from "./model";
import { boardPaint } from "./paint";
import { StrokeLayer } from "./StrokeLayer";
import { boardBounds } from "./strokes";
import { SelectionTools, Tools } from "./Tools";
import type { CanvasState } from "./useCanvas";
import { useDrawing } from "./useDrawing";
import "./canvas.css";

export interface BoardHandle {
  /** A card of a highlight or a note, at a point of the window or in the middle. */
  addCard(source: CardSource, at?: Point): void;
}

export interface BoardProps {
  state: CanvasState & { canvas: Canvas };
  highlights: Highlight[];
  notes: BookNote[];
  format: BookFormat;
  onGoTo: (place: Omit<BookPlace, "quote">) => void;
  /** The user already said yes. */
  onOpenLink: (url: string) => void;
  t: Messages;
  ref?: Ref<BoardHandle>;
  /** At the end of the bar. */
  children?: ReactNode;
}

const NODE_TYPES = { card: Card, frame: Frame };
const EDGE_TYPES = { arrow: Arrow };
/** With more than this, only what is on screen is drawn. */
const MANY = 200;
const FIT = { padding: 0.15, maxZoom: 1 };
const ZOOM = { min: 0.1, max: 2.5 };
const NO_STROKES: CanvasStroke[] = [];
const TOOL_KEYS = ["select", "pen", "marker", "eraser"] as const;

export default function Board(props: BoardProps) {
  return (
    <ReactFlowProvider>
      <BoardInside {...props} />
    </ReactFlowProvider>
  );
}

function BoardInside({ state, highlights, notes, format, onGoTo, onOpenLink, t, ref, children }: BoardProps) {
  const { canvas, change, undo, redo } = state;
  const frame = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [added, setAdded] = useState(0);
  const { strokes = NO_STROKES } = canvas;
  const [hadCards] = useState(canvas.nodes.length > 0);
  const [hadStrokes] = useState(strokes.length > 0);
  const [tool, setTool] = useState<BoardTool>("select");
  const { brushes, setBrush } = useBrushes();
  const brush = tool === "pen" || tool === "marker" ? brushes[tool] : null;
  const drawing = useDrawing(tool, brush, strokes, change);
  const { screenToFlowPosition, setViewport } = useReactFlow();
  const shown = useMemo<Shown>(
    () => ({ highlights: new Map(highlights.map((item) => [item.id, item])), notes: new Map(notes.map((item) => [item.id, item])) }),
    [highlights, notes],
  );

  const { flow, updateFlow } = useFlow(canvas, shown, t);
  const chosen = useMemo(() => {
    const nodes = flow.nodes.filter(({ selected }) => selected).map(({ data }) => data);
    const edges = flow.edges.filter(({ selected }) => selected);
    return { nodes, ids: new Set([...nodes.map(({ node }) => node.id), ...edges.map(({ id }) => id)]) };
  }, [flow]);

  const onNodesChange = (changes: NodeChangeset<FlowNode>) => {
    const before = updateFlow((old) => ({ ...old, nodes: changes.applyTo(old.nodes) }));
    let finished = false;
    let byKeys = false;
    for (const item of changes) {
      if (item.type === "dimensions" && item.resizing === false) finished = true;
      if (item.type !== "position" || item.dragging !== false) continue;
      finished = true;
      if (!before.nodes.find(({ id }) => id === item.id)?.dragging) byKeys = true;
    }
    // Only at the end of a drag: one step to undo, one save. Keys in a row are one step too.
    if (finished) change((current) => place(current, rectsOf(latestNodes())), byKeys ? `keys ${[...chosen.ids].join()}` : undefined);
  };
  const latestNodes = () => updateFlow((same) => same).nodes;
  const onEdgesChange = (changes: EdgeChangeset<FlowEdge>) => {
    updateFlow((old) => ({ ...old, edges: changes.applyTo(old.edges) }));
  };
  const select = (id: string) =>
    updateFlow(({ nodes, edges }) => ({
      nodes: nodes.map((node) => ({ ...node, selected: node.id === id })),
      edges: edges.map((edge) => ({ ...edge, selected: edge.id === id })),
    }));

  const chooseTool = (next: BoardTool) => {
    setTool(next);
    if (next === "select") return;
    // What is selected would answer to Delete, and its buttons cover the board.
    setEditing(null);
    select("");
  };
  /** The library only knows the cards. */
  const showAll = () => {
    const bounds = boardBounds(canvas);
    const size = frame.current?.getBoundingClientRect();
    if (!bounds || !size?.width) return;
    const { x, y, w: width, h: height } = bounds;
    void setViewport(getViewportForBounds({ x, y, width, height }, size.width, size.height, ZOOM.min, FIT.maxZoom, FIT.padding));
  };

  /** The middle of the board on screen, on the board. Cards in a row do not cover each other. */
  const middle = (): Point => {
    const { left, top, width, height } = frame.current?.getBoundingClientRect() ?? { left: 0, top: 0, width: 0, height: 0 };
    const { x, y } = screenToFlowPosition({ x: left + width / 2, y: top + height / 2 });
    const aside = (canvas.nodes.length % 6) * 28;
    return { x: x + aside, y: y + aside };
  };
  const addNode = (node: CanvasNode) => change((current) => add(current, node));
  const addText = () => {
    const card = newCard(null, middle());
    addNode(card);
    setEditing(card.id);
  };
  useImperativeHandle(ref, () => ({
    addCard: (source, at) => {
      const item = source.kind === "highlight" ? shown.highlights.get(source.id) : shown.notes.get(source.id);
      if (!item) return;
      const text = "quote" in item ? [item.quote, item.note].filter(Boolean).join("\n") : item.body;
      addNode(newCard(source, at ? screenToFlowPosition(at) : middle(), text));
      setAdded((count) => count + 1);
    },
  }));

  const removeChosen = () => {
    if (chosen.ids.size === 0) return;
    setEditing(null);
    change((current) => remove(current, chosen.ids));
    // The focus was in what is gone.
    frame.current?.focus({ preventScroll: true });
  };
  const goTo = useCallback(
    (node: CanvasNode) => {
      const item = shown.highlights.get(node.highlightId ?? "") ?? shown.notes.get(node.noteId ?? "");
      const target = item && placeOf(item);
      if (target) onGoTo(target);
    },
    [shown, onGoTo],
  );
  const stopEditing = useCallback((id: string | null) => {
    setEditing(id);
    if (id === null) frame.current?.focus({ preventScroll: true });
  }, []);
  const actions = useMemo<BoardActions>(
    () => ({
      t,
      format,
      editing,
      background: canvas.background,
      onEdit: stopEditing,
      onText: (id, text, mark) => change((current) => setText(current, id, text), mark),
      onGoTo: goTo,
    }),
    [t, format, editing, canvas.background, stopEditing, change, goTo],
  );

  /** With the focus here, the keys are the board's; the reader leaves alone what was already handled. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target instanceof Element && event.target.closest("input, textarea")) return;
    const key = event.key.toLowerCase();
    if (key.startsWith("arrow")) event.preventDefault();
    else if (CANVAS_KEYS.remove.keys.includes(key)) {
      event.preventDefault();
      removeChosen();
    } else if (key === "escape" && (tool !== "select" || chosen.ids.size > 0)) {
      event.preventDefault();
      // First what is being drawn, then the tool.
      if (drawing.cancel.current) drawing.cancel.current();
      else if (tool !== "select") setTool("select");
      else select("");
    } else if (!event.altKey && (pressed(CANVAS_KEYS.redo, event) || pressed(REDO_WITH_Y, event))) {
      event.preventDefault();
      redo();
    } else if (!event.altKey && pressed(CANVAS_KEYS.undo, event)) {
      event.preventDefault();
      undo();
    } else if (!event.altKey && !event.shiftKey) {
      const next = TOOL_KEYS.find((one) => pressed(CANVAS_KEYS[one], event));
      if (!next) return;
      event.preventDefault();
      chooseTool(next);
    }
  };
  useOwnWheel(frame);

  const cards = chosen.nodes.filter(({ node }) => node.kind !== "group");
  const colors = new Set(chosen.nodes.map(({ node, shown: item }) => node.color ?? (item && "color" in item ? item.color : null)));
  const paint = useMemo(() => boardPaint(canvas.background), [canvas.background]);
  const [only] = chosen.ids.size === 1 ? chosen.ids : [];
  const writes = chosen.nodes[0] ? ["text", "group"].includes(chosen.nodes[0].node.kind) : true;
  const [first, second] = chosen.ids.size === 2 && chosen.nodes.length === 2 ? chosen.nodes : [];

  return (
    <>
      <Tools
        onText={addText}
        onGroup={() => change((current) => group(current, new Set(cards.map(({ node }) => node.id)), middle()))}
        onUndo={state.canUndo ? undo : null}
        onRedo={state.canRedo ? redo : null}
        background={canvas.background ?? null}
        onBackground={(color, mark) => change((current) => setBackground(current, color), mark)}
        drawing={<DrawingTools tool={tool} onTool={chooseTool} brush={brush} onBrush={(next) => brush && setBrush(tool as CanvasStroke["tool"], next)} t={t} />}
        t={t}
      >
        {children}
      </Tools>
      <div
        ref={frame}
        data-canvas-board
        role="region"
        aria-label={t.canvas}
        tabIndex={-1}
        className="canvas-board relative min-h-0 flex-1 outline-none"
        onKeyDown={onKeyDown}
        data-tool={tool === "select" ? undefined : tool}
        onPointerDownCapture={(event) => {
          holdBookUntilUp();
          drawing.start(event);
        }}
        onClickCapture={(event: MouseEvent) => {
          // The credit of the library: like every link, it asks before leaving the app.
          const anchor = event.target instanceof Element ? event.target.closest("a") : null;
          if (!anchor) return;
          event.preventDefault();
          setLink(webLink(anchor.href));
        }}
      >
        <Actions value={actions}>
          <ReactFlow<FlowNode, FlowEdge>
            style={paint}
            nodes={flow.nodes}
            edges={flow.edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={({ source, target }) => change((current) => connect(current, source, target))}
            onNodeDoubleClick={(_, { data: { node } }) => (node.kind === "text" || node.kind === "group" ? setEditing(node.id) : goTo(node))}
            onEdgeDoubleClick={(_, { id }) => setEditing(id)}
            connectionMode={ConnectionMode.Loose}
            // These listen to the whole window, and the book is there too. Delete is in `onKeyDown`.
            deleteKeyCode={null}
            panActivationKeyCode={null}
            zoomOnDoubleClick={false}
            elevateNodesOnSelect={false}
            // A chosen arrow would cover its own text.
            elevateEdgesOnSelect={false}
            onlyRenderVisibleElements={canvas.nodes.length > MANY}
            minZoom={ZOOM.min}
            maxZoom={ZOOM.max}
            // With a tool in hand, only the middle button and a finger move the board.
            panOnDrag={tool === "select" ? true : [1]}
            selectionKeyCode={tool === "select" ? undefined : null}
            // Only a board with cards: an empty one would jump when the first comes.
            fitView={hadCards && !hadStrokes}
            fitViewOptions={FIT}
            onInit={hadStrokes ? showAll : undefined}
            defaultMarkerColor={null}
            ariaLabelConfig={useMemo(() => labels(t), [t])}
            attributionPosition="bottom-center"
          >
            <Background gap={24} />
            <Controls showInteractive={false} showFitView={false}>
              <ControlButton onClick={showAll} title={t.showAll} aria-label={t.showAll}>
                <MaximizeIcon />
              </ControlButton>
            </Controls>
            <ViewportPortal>
              <StrokeLayer strokes={strokes} live={drawing.live} label={t.drawing} />
            </ViewportPortal>
            <MiniMap pannable zoomable style={{ width: 140, height: 96 }} />
          </ReactFlow>
        </Actions>
        {chosen.ids.size > 0 && (
          <SelectionTools
            color={colors.size === 1 ? [...colors][0] : undefined}
            onColor={chosen.nodes.length > 0 ? (color, mark) => change((current) => setColor(current, chosen.ids, color), mark) : null}
            onEdit={only && writes ? () => setEditing(only) : null}
            onConnect={first && second ? () => change((current) => connect(current, first.node.id, second.node.id)) : null}
            onRemove={removeChosen}
            t={t}
          />
        )}
        {canvas.nodes.length + strokes.length === 0 && tool === "select" && <p style={paint && { color: paint["--mark"] }} className="pointer-events-none absolute inset-x-8 top-1/3 z-10 text-center text-sm text-muted-foreground">{t.canvasEmpty}</p>}
        <p role="status" className="sr-only" key={added}>
          {added > 0 && t.addedToCanvas}
        </p>
      </div>
      {link && (
        // Escape closes the dialog, nothing of the reader.
        <div onKeyDown={(event) => event.nativeEvent.stopPropagation()}>
          <LinkDialog
            url={link}
            text={t.canvasCreditText}
            onOpen={() => {
              onOpenLink(link);
              setLink(null);
            }}
            onClose={() => setLink(null)}
            t={t}
          />
        </div>
      )}
    </>
  );
}

/** What the library draws follows the canvas; in between, a drag changes only what is drawn. */
function useFlow(canvas: Canvas, shown: Shown, t: Messages) {
  type Flow = { nodes: FlowNode[]; edges: FlowEdge[] };
  const follow = (old: Flow): Flow => ({
    nodes: flowNodes(canvas, shown, old.nodes, (node, item) => {
      const text = item ? ("quote" in item ? item.quote : item.body) : node.body;
      const kind = { highlight: t.highlight, note: t.note, text: t.textCard, group: t.group }[node.kind];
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

/** Ctrl with the wheel zooms the board, not the letters of the book. */
function useOwnWheel(frame: { current: HTMLElement | null }) {
  useEffect(() => {
    const element = frame.current;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
    };
    element?.addEventListener("wheel", onWheel, { passive: false });
    return () => element?.removeEventListener("wheel", onWheel);
  }, [frame]);
}

function holdBookUntilUp() {
  const release = holdBook();
  const up = () => {
    release();
    window.removeEventListener("pointerup", up, { capture: true });
    window.removeEventListener("pointercancel", up, { capture: true });
  };
  window.addEventListener("pointerup", up, { capture: true });
  window.addEventListener("pointercancel", up, { capture: true });
}

const labels = (t: Messages) => ({
  "node.a11yDescription.default": t.cardKeysHint,
  "node.a11yDescription.ariaLiveMessage": () => t.cardMoved,
  "edge.a11yDescription.default": t.arrowKeysHint,
  "controls.ariaLabel": t.canvasTools,
  "controls.zoomIn.ariaLabel": t.canvasZoomIn,
  "controls.zoomOut.ariaLabel": t.canvasZoomOut,
  "controls.fitView.ariaLabel": t.showAll,
  "minimap.ariaLabel": t.miniMap,
  "handle.ariaLabel": t.connectionPoint,
});
