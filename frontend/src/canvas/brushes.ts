import { useState } from "react";
import type { HexColor, StrokeTool } from "../contracts";

/** What the mouse does on the board. */
export type BoardTool = "select" | StrokeTool | "eraser";

export interface Brush {
  /** Null, only for the pen: the one that reads on the board. */
  color: HexColor | null;
  size: number;
}

/** On the board, from fine to very thick. */
export const SIZES: Record<StrokeTool, readonly [number, number, number, number]> = { pen: [2, 4, 8, 14], marker: [12, 20, 32, 48] };

/** Each tool keeps its own while the app is open, whatever the book. */
const last: Record<StrokeTool, Brush> = { pen: { color: null, size: SIZES.pen[1] }, marker: { color: "#facc15", size: SIZES.marker[1] } };

export function useBrushes() {
  const [brushes, setBrushes] = useState({ ...last });
  const setBrush = (tool: StrokeTool, change: Partial<Brush>) => {
    last[tool] = { ...last[tool], ...change };
    setBrushes({ ...last });
  };
  return { brushes, setBrush };
}
