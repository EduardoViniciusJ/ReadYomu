import { Panel, useReactFlow, useViewportStore } from "@xyflow/react";
import { memo, type PointerEvent, useEffect, useMemo, useRef } from "react";
import { MAP_SIZE, type MapColor, mapPaths, mapView } from "./mapPaths";
import type { Rect } from "./model";

interface BigMapProps {
  cards: (Rect & { color: MapColor })[];
  label: string;
}

/**
 * The map of a board with many cards. The library's has an element for each one, all of them
 * listening to every move of the board; this one has a path for each color. It looks and
 * answers the same: drag it to move the board, and the wheel zooms.
 */
export function BigMap({ cards, label }: BigMapProps) {
  const svg = useRef<SVGSVGElement>(null);
  const { getViewport, setViewport, zoomTo } = useReactFlow();
  const [x, y, zoom] = useViewportStore(({ transform }) => transform);
  const width = useViewportStore((state) => state.width);
  const height = useViewportStore((state) => state.height);
  const { paths, bounds } = useMemo(() => mapPaths(cards), [cards]);
  const seen = { x: -x / zoom, y: -y / zoom, w: width / zoom, h: height / zoom };
  const { view, scale } = mapView(bounds, seen);

  useEffect(() => {
    const element = svg.current;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const step = event.deltaMode === 1 ? 0.05 : event.deltaMode ? 1 : 0.002;
      void zoomTo(getViewport().zoom * 2 ** (-event.deltaY * step));
    };
    element?.addEventListener("wheel", onWheel, { passive: false });
    return () => element?.removeEventListener("wheel", onWheel);
  }, [getViewport, zoomTo]);

  const last = useRef<{ x: number; y: number } | null>(null);
  const stop = () => {
    last.current = null;
  };
  const move = ({ clientX, clientY }: PointerEvent) => {
    if (!last.current) return;
    const now = getViewport();
    const far = scale * now.zoom;
    void setViewport({ x: now.x - (clientX - last.current.x) * far, y: now.y - (clientY - last.current.y) * far, zoom: now.zoom });
    last.current = { x: clientX, y: clientY };
  };
  const around = { x: view.x - view.w, y: view.y - view.h, w: view.w * 3, h: view.h * 3 };
  return (
    <Panel position="bottom-right" className="react-flow__minimap" style={MAP_SIZE}>
      <svg
        ref={svg}
        {...MAP_SIZE}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        className="react-flow__minimap-svg touch-none"
        role="img"
        aria-label={label}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          last.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerMove={move}
        onPointerUp={stop}
        onPointerCancel={stop}
      >
        <Cards paths={paths} />
        <path className="react-flow__minimap-mask" d={box(around) + box(seen)} fillRule="evenodd" pointerEvents="none" />
      </svg>
    </Panel>
  );
}

const box = ({ x, y, w, h }: Rect) => `M${x},${y}h${w}v${h}h${-w}z`;

/** Drawn again only when a card changes, not when the board moves. */
const Cards = memo(({ paths }: { paths: Map<MapColor, string> }) =>
  [...paths].map(([color, d]) => <path key={color} className="react-flow__minimap-node" d={d} style={{ fill: color || undefined }} shapeRendering="crispEdges" />),
);
