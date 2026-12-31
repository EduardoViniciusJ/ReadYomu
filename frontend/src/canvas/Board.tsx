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
  useViewportStore,
  ViewportPortal,
} from "@xyflow/react";
import { DownloadIcon, ImageIcon, MapIcon, MaximizeIcon, PenToolIcon, XIcon } from "lucide-react";
import {
  type ComponentProps,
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
import { IconButton } from "../components/ui/icon-button";
import type { BookFormat, BookNote, Canvas, CanvasNode, CanvasStore, CanvasStroke, Highlight } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { CANVAS_KEYS, pressed, READER_KEYS, REDO_WITH_Y } from "../keys";
import { placeOf } from "../reader/annotations/NotesPanel";
import { LinkDialog, webLink } from "../reader/LinkDialog";
import type { BookPlace } from "../reader/types";
import { BigMap } from "./BigMap";
import { type BoardTool, useBrushes } from "./brushes";
import { Actions, type BoardActions, Arrow, Card, Frame } from "./cards";
import { holdBook } from "./dragCard";
import { DrawingTools } from "./DrawingTools";
import type { BoardFormat } from "./export/exportBoard";
import { type FlowEdge, type FlowNode, movedRects } from "./flow";
import { ChoiceMenu, InsertTools } from "./InsertTools";
import { MAP_SIZE } from "./mapPaths";
import { type PulledPage, newPage, newPicture, newShape } from "./newCards";
import { add, type CardSource, connect, group, newCard, place, type Point, remove, setBackground, setColor, setText, type Shown } from "./model";
import { boardPaint } from "./paint";
import { PageCard, PictureCard, ShapeCard } from "./pictureCards";
import { usePictures } from "./pictures";
import { StrokeLayer } from "./StrokeLayer";
import { boardBounds } from "./strokes";
import { SelectionTools, Tools } from "./Tools";
import { useAddPicture } from "./useAddPicture";
import type { CanvasState } from "./useCanvas";
import { useDrawing } from "./useDrawing";
import { useExport } from "./useExport";
import { mapColor, useFlow } from "./useFlow";
import "./canvas.css";

export interface BoardHandle {
  /** A card of a highlight or a note, at a point of the window or in the middle. False: not yet, try again when the board changes. */
  addCard(source: CardSource, at?: Point): boolean;
  addPage(page: PulledPage, at?: Point): boolean;
}

export interface BoardProps {
  state: CanvasState & { canvas: Canvas };
  store: CanvasStore;
  bookId: string;
  highlights: Highlight[];
  notes: BookNote[];
  format: BookFormat;
  onGoTo: (place: Omit<BookPlace, "quote">) => void;
  /** The user already said yes. */
  onOpenLink: (url: string) => void;
  t: Messages;
  ref?: Ref<BoardHandle>;
  /** In the bar, what pulls the page beside the board. */
  pullPage?: ReactNode;
  /** At the end of the bar. */
  children?: ReactNode;
}

const NODE_TYPES = { card: Card, frame: Frame, page: PageCard, picture: PictureCard, shape: ShapeCard };
const EDGE_TYPES = { arrow: Arrow };
/** With more than this, only what is on screen is drawn, and the map is `BigMap`. */
const MANY = 200;
/** The same for pictures, which weigh more. */
const MANY_PICTURES = 20;
/** Below this zoom, the points to pull an arrow from are too small to catch. */
const FAR = 0.3;
const FIT = { padding: 0.15, maxZoom: 1 };
const ZOOM = { min: 0.1, max: 2.5 };
const NO_STROKES: CanvasStroke[] = [];
const FORMATS: ComponentProps<typeof ChoiceMenu<BoardFormat>>["choices"] = [
  { value: "png", name: "exportPng", Icon: ImageIcon },
  { value: "svg", name: "exportSvg", Icon: PenToolIcon },
];
/** What has a text of its own. */
const WRITTEN: CanvasNode["kind"][] = ["text", "group", "shape"];
/** Kept while the app is open, whatever the book. */
let mapShown = true;
const BOOK_JUMPS = [READER_KEYS.prevBookHighlight, READER_KEYS.nextBookHighlight];
const TOOL_KEYS = ["select", "pen", "marker", "eraser"] as const;

export default function Board(props: BoardProps) {
  return (
    <ReactFlowProvider>
      <BoardInside {...props} />
    </ReactFlowProvider>
  );
}

function BoardInside({ state, store, bookId, highlights, notes, format, onGoTo, onOpenLink, t, ref, pullPage, children }: BoardProps) {
  const { canvas, change, undo, redo } = state;
  const frame = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [added, setAdded] = useState(0);
  const { strokes = NO_STROKES } = canvas;
  const [hadSome] = useState(canvas.nodes.length + strokes.length > 0);
  const [tool, setTool] = useState<BoardTool>("select");
  const { brushes, setBrush } = useBrushes();
  const brush = tool === "pen" || tool === "marker" ? brushes[tool] : null;
  const drawing = useDrawing(tool, brush, strokes, change);
  const { screenToFlowPosition, setViewport } = useReactFlow();
  // Before it, no point of the window is on the board.
  const [ready, setReady] = useState(false);
  const [withMap, setWithMap] = useState(mapShown);
  const [notice, setNotice] = useState<{ key: MessageKey; failed: boolean } | null>(null);
  const failed = (reason: unknown) => setNotice({ key: errorKey(reason), failed: true });
  const pictures = usePictures(store, bookId);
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
    const finished = new Set<string>();
    const held = new Set<string>();
    let byKeys = false;
    for (const item of changes) {
      if (item.type === "dimensions" && item.resizing === false) finished.add(item.id);
      if (item.type !== "position" || item.dragging !== false) continue;
      finished.add(item.id);
      if (held.size === 0) for (const { id, dragging } of before.nodes) if (dragging) held.add(id);
      if (!held.has(item.id)) byKeys = true;
    }
    // Only at the end of a drag: one step to undo, one save. Keys in a row are one step too.
    // Only those cards: the AI may have just moved the others, not on the screen yet.
    if (finished.size > 0) change((current) => place(current, movedRects(latestNodes(), finished)), byKeys ? `keys ${[...chosen.ids].join()}` : undefined);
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
      if (!item || !ready) return false;
      const text = "quote" in item ? [item.quote, item.note].filter(Boolean).join("\n") : item.body;
      addNode(newCard(source, at ? screenToFlowPosition(at) : middle(), text));
      setAdded((count) => count + 1);
      return true;
    },
    addPage: (page, at) => {
      if (!ready) return false;
      addNode(newPage(page, at ? screenToFlowPosition(at) : middle()));
      setAdded((count) => count + 1);
      return true;
    },
  }));
  /** The library only hears of the card once the board is drawn again. */
  const toSelect = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (toSelect.current) select(toSelect.current);
    toSelect.current = null;
  }, [canvas]);
  const addSelected = (node: CanvasNode) => {
    toSelect.current = node.id;
    addNode(node);
  };
  const addPicture = useAddPicture(store, bookId, pictures, (picture) => addSelected(newPicture(picture, middle())), failed);
  const { exporting, start: exportAs } = useExport({ frame, canvas, store, bookId, pictures, onDone: (key) => setNotice({ key, failed: false }), onError: failed });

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
      const place = node.place ?? item;
      const target = place && placeOf(place);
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
      pictures,
    }),
    [t, format, editing, canvas.background, stopEditing, change, goTo, pictures],
  );

  /** With the focus here, the keys are the board's; the reader leaves alone what was already handled. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target instanceof Element && event.target.closest("input, textarea")) return;
    const key = event.key.toLowerCase();
    // Not even the ones it has no use for: they would move the book beside it.
    if (key.startsWith("arrow") || BOOK_JUMPS.some((jump) => pressed(jump, event))) event.preventDefault();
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

  const isFar = useViewportStore(({ transform }) => transform[2] < FAR);
  const isBig = canvas.nodes.length > MANY;
  const hasManyPictures = useMemo(() => canvas.nodes.filter(({ imageId }) => imageId).length > MANY_PICTURES, [canvas.nodes]);
  const onMap = useMemo(() => {
    if (!isBig) return [];
    const nodes = canvas.nodes.map((node) => ({ ...rectOf(node), kind: node.kind, color: mapColor(node, shown.highlights.get(node.highlightId ?? "")) }));
    return [...nodes.filter(({ kind }) => kind === "group"), ...nodes.filter(({ kind }) => kind !== "group")];
  }, [isBig, canvas.nodes, shown]);
  const cards = chosen.nodes.filter(({ node }) => node.kind !== "group");
  const colors = new Set(chosen.nodes.map(({ node, shown: item }) => node.color ?? (item && "color" in item ? item.color : null)));
  const paint = useMemo(() => boardPaint(canvas.background), [canvas.background]);
  const [only] = chosen.ids.size === 1 ? chosen.ids : [];
  const writes = chosen.nodes[0] ? WRITTEN.includes(chosen.nodes[0].node.kind) : true;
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
        pullPage={pullPage}
        insert={<InsertTools onShape={(shape) => addSelected(newShape(shape, middle()))} onPicture={addPicture.choose && (() => { setNotice(null); addPicture.choose?.(); })} t={t} />}
      >
        <ChoiceMenu
          name={t.exportCanvas}
          Icon={DownloadIcon}
          choices={FORMATS}
          disabled={exporting || canvas.nodes.length + strokes.length === 0}
          onChoose={(next) => {
            setNotice(null);
            // The file shows the board, not what is being done on it.
            setEditing(null);
            select("");
            exportAs(next);
          }}
          t={t}
        />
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
        onPaste={(event) => {
          setNotice(null);
          addPicture.onPaste(event);
        }}
        data-tool={tool === "select" ? undefined : tool}
        data-far={isFar || undefined}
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
            onNodeDoubleClick={(_, { data: { node } }) => (WRITTEN.includes(node.kind) ? setEditing(node.id) : goTo(node))}
            onEdgeDoubleClick={(_, { id }) => setEditing(id)}
            connectionMode={ConnectionMode.Loose}
            // These listen to the whole window, and the book is there too. Delete is in `onKeyDown`.
            deleteKeyCode={null}
            panActivationKeyCode={null}
            zoomOnDoubleClick={false}
            elevateNodesOnSelect={false}
            // A chosen arrow would cover its own text.
            elevateEdgesOnSelect={false}
            onlyRenderVisibleElements={!exporting && (isBig || hasManyPictures)}
            minZoom={ZOOM.min}
            maxZoom={ZOOM.max}
            // With a tool in hand, only the middle button and a finger move the board.
            panOnDrag={tool === "select" ? true : [1]}
            selectionKeyCode={tool === "select" ? undefined : null}
            onInit={() => {
              // An empty one would jump when the first card comes.
              if (hadSome) showAll();
              setReady(true);
            }}
            defaultMarkerColor={null}
            ariaLabelConfig={useMemo(() => labels(t), [t])}
            attributionPosition="bottom-center"
          >
            <Background gap={24} />
            <Controls showInteractive={false} showFitView={false}>
              <ControlButton onClick={showAll} title={t.showAll} aria-label={t.showAll}>
                <MaximizeIcon />
              </ControlButton>
              <ControlButton
                aria-pressed={withMap}
                title={withMap ? t.hideMiniMap : t.showMiniMap}
                aria-label={withMap ? t.hideMiniMap : t.showMiniMap}
                onClick={() => {
                  mapShown = !withMap;
                  setWithMap(mapShown);
                }}
              >
                <MapIcon />
              </ControlButton>
            </Controls>
            <ViewportPortal>
              <StrokeLayer strokes={strokes} live={drawing.live} label={t.drawing} />
            </ViewportPortal>
            {withMap && (isBig ? <BigMap cards={onMap} label={t.miniMap} /> : <MiniMap<FlowNode> pannable zoomable nodeColor={({ data }) => mapColor(data.node, data.shown)} style={MAP_SIZE} />)}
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
        {(notice || exporting) && (
          <div className="absolute top-3 right-3 z-10 flex max-w-80 animate-born items-center gap-1 rounded-md border border-border bg-popover py-1 pr-1 pl-3 text-sm">
            <p role={notice?.failed ? "alert" : "status"} className={notice?.failed ? "text-destructive" : ""}>
              {t[notice?.key ?? "exportingCanvas"]}
            </p>
            {notice && (
              <IconButton size="icon-xs" aria-label={t.close} onClick={() => setNotice(null)}>
                <XIcon />
              </IconButton>
            )}
          </div>
        )}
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

const rectOf = ({ x, y, w, h }: CanvasNode) => ({ x, y, w, h });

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
