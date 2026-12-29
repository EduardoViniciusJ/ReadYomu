import { useCallback, useState } from "react";
import { boardWidth, MIN_BOARD, MIN_BOOK } from "../canvas/boardWidth";
import { clampPanelWidth, DEFAULT_PANEL_WIDTH, MIN_PANEL_WIDTH } from "./panelWidth";
import type { Panel } from "./useReaderPanel";
import { useWindowWidth } from "./useWindow";

/** The narrowest the top bar can be with every button whole. */
const TOP_BAR_MIN = 360;

/** How the book, the board and the panel share the width of the window. */
export function useReaderLayout(panel: Panel | null, savedPanelWidth: number) {
  const windowWidth = useWindowWidth();
  // While the edge of the panel is dragged; saved only when it stops.
  const [liveWidth, setLiveWidth] = useState<number | null>(null);
  // The board of the book: beside it, or over it with the book still open under it.
  const [board, setBoard] = useState<"side" | "full" | null>(null);
  const [wantedBoard, setWantedBoard] = useState<number | null>(null);
  // Without room for the three, the panel goes over the board.
  const isTight = windowWidth - MIN_PANEL_WIDTH < MIN_BOOK + MIN_BOARD;
  const panelOver = board !== null && isTight;
  const panelSpace = board !== null && !panelOver ? windowWidth - MIN_BOARD : windowWidth;
  const panelWidth = clampPanelWidth(liveWidth ?? savedPanelWidth, panelSpace);
  const besidePanel = panel === null || panelOver ? 0 : panel === "toc" ? panelWidth : DEFAULT_PANEL_WIDTH;
  const space = windowWidth - besidePanel;
  return {
    /** The top bar does not fit beside the panel: it takes the window and the panel starts below it. */
    barAcross: besidePanel > 0 && space < TOP_BAR_MIN,
    besidePanel,
    board,
    setBoard,
    /** Whatever happens in the book has to be seen: the board stops covering it. */
    uncover: useCallback(() => setBoard((view) => view && "side"), []),
    /** The board is over the book. */
    covered: board === "full",
    boardWidth: boardWidth(wantedBoard, space),
    setBoardWidth: setWantedBoard,
    /** The width for the book and the board. */
    space,
    isTight,
    panelOver,
    panelWidth,
    /** The window, as far as the panel may grow. */
    panelSpace,
    setPanelWidth: setLiveWidth,
  };
}
