import { MaximizeIcon, PanelLeftIcon, XIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { BoardEdge } from "../canvas/BoardEdge";
import { CanvasPane } from "../canvas/CanvasPane";
import { Tool } from "../canvas/Tools";

interface BoardSectionProps extends Omit<ComponentProps<typeof CanvasPane>, "children"> {
  /** It covers the book. */
  full: boolean;
  onFull: (full: boolean) => void;
  onClose: () => void;
  width: number;
  /** The width it shares with the book. */
  space: number;
  onWidth: (width: number | null) => void;
}

/** The board of the open book. In full it only grows over the book, which keeps its width and its pages. */
export function BoardSection({ full, onFull, onClose, width, space, onWidth, ...pane }: BoardSectionProps) {
  const { t } = pane;
  return (
    <section aria-label={t.canvas} className={`shrink-0 ${full ? "" : "relative"}`} style={{ width }}>
      <div
        className={`absolute inset-0 flex flex-col bg-background ${full ? "z-10" : "border-l border-border"}`}>
        {!full && <BoardEdge width={width} space={space} onWidth={onWidth} t={t} />}
        <CanvasPane {...pane}>
          <Tool name={full ? t.canvasSide : t.canvasFull} Icon={full ? PanelLeftIcon : MaximizeIcon} onClick={() => onFull(!full)} />
          <Tool name={t.closeCanvas} Icon={XIcon} onClick={onClose} />
        </CanvasPane>
      </div>
    </section>
  );
}
