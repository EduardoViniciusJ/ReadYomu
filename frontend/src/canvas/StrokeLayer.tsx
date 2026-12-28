import { memo, type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { CanvasStroke, HexColor, StrokeTool } from "../contracts";
import { firstStrokes, outlinePath, type StrokeShape, strokeOutline, strokePath } from "./strokes";

/** Points on each frame while the board opens: all the outlines at once would stop it. */
const EACH_FRAME = 5_000;

export interface LiveStroke {
  /** Null: nothing is being drawn. */
  show(stroke: (StrokeShape & { color: HexColor | null }) | null): void;
  /** Touched by the eraser, which has not been let go yet. */
  hide(id: string): void;
  /** Shows again everything hidden. */
  restore(): void;
}

interface StrokeLayerProps {
  strokes: CanvasStroke[];
  /** What is still being drawn or erased goes straight to the screen: the board waits for its end. */
  live: Ref<LiveStroke>;
  label: string;
}

/** The drawing, over the cards. The marker is always under the pen. */
export const StrokeLayer = memo(function StrokeLayer({ strokes, live, label }: StrokeLayerProps) {
  const pen = useRef<SVGPathElement>(null);
  const marker = useRef<SVGPathElement>(null);
  const all = useRef<SVGSVGElement>(null);
  const hidden = useRef<SVGElement[]>([]);
  useImperativeHandle(live, () => ({
    show(stroke) {
      for (const [tool, { current: path }] of [["pen", pen] as const, ["marker", marker] as const]) {
        const mine = stroke?.tool === tool ? stroke : null;
        path?.setAttribute("d", mine ? outlinePath(strokeOutline(mine)) : "");
        if (path && mine) path.style.fill = mine.color ?? "";
      }
    },
    hide(id) {
      const path = all.current?.querySelector<SVGElement>(`[data-stroke="${id}"]`);
      if (!path) return;
      path.style.display = "none";
      hidden.current.push(path);
    },
    restore() {
      for (const path of hidden.current.splice(0)) path.style.display = "";
    },
  }));

  const [points, setPoints] = useState(EACH_FRAME);
  const ready = firstStrokes(strokes, points);
  const waiting = ready < strokes.length;
  useEffect(() => {
    // Once all are there, a new one never waits.
    if (!waiting) return setPoints(Infinity);
    const frame = requestAnimationFrame(() => setPoints((count) => count + EACH_FRAME));
    return () => cancelAnimationFrame(frame);
  }, [waiting, points]);
  const shown = waiting ? strokes.slice(0, ready) : strokes;
  const of = (tool: StrokeTool) => shown.filter((stroke) => stroke.tool === tool).map((stroke) => <Stroke key={stroke.id} stroke={stroke} />);
  return (
    <svg ref={all} className="canvas-drawing" role={strokes.length > 0 ? "img" : undefined} aria-label={strokes.length > 0 ? label : undefined} aria-hidden={strokes.length === 0}>
      <g data-tool="marker">
        {of("marker")}
        <path ref={marker} />
      </g>
      <g data-tool="pen">
        {of("pen")}
        <path ref={pen} />
      </g>
    </svg>
  );
});

const Stroke = memo(({ stroke }: { stroke: CanvasStroke }) => <path data-stroke={stroke.id} d={strokePath(stroke)} style={{ fill: stroke.color ?? undefined }} />);
