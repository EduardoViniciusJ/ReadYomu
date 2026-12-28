import { useReactFlow } from "@xyflow/react";
import { type PointerEvent as ReactPointerEvent, useEffect, useRef } from "react";
import type { Canvas, CanvasStroke } from "../contracts";
import type { BoardTool, Brush } from "./brushes";
import type { LiveStroke } from "./StrokeLayer";
import { addStroke, follow, isLong, nextTrail, removeStrokes, startTrail, strokesAlong } from "./strokes";

/** How far from the pointer the eraser reaches, on the screen. */
const ERASER = 8;
/** The other end of a pen, as `buttons` tells it. */
const PEN_ERASER = 32;

type Change = (next: (canvas: Canvas) => Canvas, mark?: string) => void;

/**
 * Drawing and erasing with the pointer. Everything between pressing and letting go is one
 * step to undo. A finger and the middle button are the library's: they move the board.
 */
export function useDrawing(tool: BoardTool, brush: Brush | null, strokes: CanvasStroke[], change: Change) {
  const { screenToFlowPosition, getZoom } = useReactFlow();
  const live = useRef<LiveStroke>(null);
  /** Gives up what is being drawn; null when nothing is. */
  const cancel = useRef<(() => void) | null>(null);
  // Another tool, or the board closing, in the middle of a stroke.
  useEffect(() => () => cancel.current?.(), [tool]);

  const start = (event: ReactPointerEvent) => {
    if (tool === "select" || cancel.current || event.pointerType === "touch") return;
    const erases = tool === "eraser" || (event.pointerType === "pen" && (event.buttons & PEN_ERASER) !== 0);
    if (event.button !== 0 && !(erases && event.pointerType === "pen")) return;
    if (!(event.target instanceof Element) || !event.target.closest(".react-flow__pane")) return;
    const mark = crypto.randomUUID();
    const gesture = erases ? erase(mark) : draw(mark);
    gesture.move(event.nativeEvent);

    const mine = (next: PointerEvent) => next.pointerId === event.pointerId;
    const move = (next: PointerEvent) => {
      if (!mine(next)) return;
      // The browser joins the moves of one frame; a fast curve needs all of them.
      const all = next.getCoalescedEvents?.() ?? [];
      for (const one of all.length > 0 ? all : [next]) gesture.move(one);
      gesture.show();
    };
    const end = () => {
      cancel.current = null;
      live.current?.show(null);
      live.current?.restore();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    // Taken away by the system, what was drawn stays too.
    const up = (next: PointerEvent) => {
      if (!mine(next)) return;
      if (next.type === "pointerup") gesture.move(next);
      end();
      gesture.finish();
    };
    cancel.current = end;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    gesture.show();
  };

  const placeOf = ({ clientX, clientY }: PointerEvent) => screenToFlowPosition({ x: clientX, y: clientY });

  const draw = (mark: string) => {
    if ((tool !== "pen" && tool !== "marker") || !brush) return NOTHING;
    const pressureOf = ({ pointerType, pressure }: PointerEvent) => (pointerType === "pen" && tool === "pen" ? pressure : null);
    let trail: ReturnType<typeof startTrail> | null = null;
    const stroke = (points: NonNullable<typeof trail>) => ({ tool, ...brush, ...points });
    const add = (points: NonNullable<typeof trail>) => change((canvas) => addStroke(canvas, stroke(points)), mark);
    return {
      move(event: PointerEvent) {
        // The pen is already off the table: its last pressure is none.
        if (trail && event.type === "pointerup" && event.pointerType === "pen") return;
        if (!trail) trail = startTrail(placeOf(event), pressureOf(event));
        else follow(trail, placeOf(event), pressureOf(event), getZoom());
        if (!isLong(trail)) return;
        add(trail);
        trail = nextTrail(trail);
      },
      show: () => live.current?.show(trail && stroke(trail)),
      finish: () => trail && add(trail),
    };
  };

  const erase = (mark: string) => {
    let from: { x: number; y: number } | null = null;
    let left = strokes;
    const gone = new Set<string>();
    return {
      move(event: PointerEvent) {
        const to = placeOf(event);
        const touched = strokesAlong(left, from ?? to, to, ERASER / getZoom());
        from = to;
        if (touched.length === 0) return;
        for (const { id } of touched) {
          gone.add(id);
          live.current?.hide(id);
        }
        left = left.filter(({ id }) => !gone.has(id));
      },
      show() {},
      finish: () => change((canvas) => removeStrokes(canvas, gone), mark),
    };
  };

  return { live, start, cancel };
}

const NOTHING = { move(_: PointerEvent) {}, show() {}, finish() {} };
