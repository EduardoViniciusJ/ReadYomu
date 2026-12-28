import { EraserIcon, HighlighterIcon, type LucideIcon, MousePointer2Icon, PaletteIcon, PenLineIcon } from "lucide-react";
import { IconButton } from "../components/ui/icon-button";
import type { MessageKey, Messages } from "../i18n";
import { CANVAS_KEYS } from "../keys";
import { type BoardTool, type Brush, SIZES } from "./brushes";
import { ColorMenu } from "./ColorMenu";
import { hexOf } from "./paint";

const TOOLS: { tool: BoardTool; Icon: LucideIcon }[] = [
  { tool: "select", Icon: MousePointer2Icon },
  { tool: "pen", Icon: PenLineIcon },
  { tool: "marker", Icon: HighlighterIcon },
  { tool: "eraser", Icon: EraserIcon },
];
const SIZE_NAMES: MessageKey[] = ["strokeFine", "strokeMedium", "strokeThick", "strokeVeryThick"];

interface DrawingToolsProps {
  tool: BoardTool;
  onTool: (tool: BoardTool) => void;
  /** Of the pen or the marker in use; null with another tool. */
  brush: Brush | null;
  onBrush: (change: Partial<Brush>) => void;
  t: Messages;
}

/** What the mouse does on the board, and how what it draws looks. */
export function DrawingTools({ tool, onTool, brush, onBrush, t }: DrawingToolsProps) {
  return (
    <>
      <div role="group" aria-label={t.drawingTools} className="flex items-center gap-1">
        {TOOLS.map(({ tool: one, Icon }) => {
          const { label, shown } = CANVAS_KEYS[one];
          return (
            <IconButton key={one} aria-label={t[label]} aria-keyshortcuts={shown} hint={`${t[label]} (${shown})`} aria-pressed={one === tool} chosen={one === tool} onClick={() => onTool(one)}>
              <Icon />
            </IconButton>
          );
        })}
      </div>
      {brush && (tool === "pen" || tool === "marker") && (
        <div role="group" aria-label={t.strokeStyle} className="flex items-center gap-1">
          <ColorMenu
            name={t.strokeColor}
            Icon={PaletteIcon}
            color={brush.color}
            themeColor="--card"
            // A marker with the color of the text would hide what it marks.
            noneName={tool === "pen" ? t.boardInk : null}
            onColor={(color) => onBrush({ color: color && hexOf(color) })}
            t={t}
          />
          {SIZES[tool].map((size, at) => {
            const name = t[SIZE_NAMES[at] ?? "strokeMedium"];
            return (
              <IconButton key={size} aria-label={name} aria-pressed={size === brush.size} chosen={size === brush.size} onClick={() => onBrush({ size })}>
                <span aria-hidden="true" className="rounded-full bg-current" style={{ width: 4 + at * 4, height: 4 + at * 4 }} />
              </IconButton>
            );
          })}
        </div>
      )}
      <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
    </>
  );
}
