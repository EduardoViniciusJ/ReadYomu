import { ArrowRightIcon, GroupIcon, type LucideIcon, PaintBucketIcon, PaletteIcon, PencilIcon, Redo2Icon, Trash2Icon, TypeIcon, Undo2Icon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../components/ui/button";
import { IconButton } from "../components/ui/icon-button";
import type { CanvasColor, HexColor } from "../contracts";
import type { Messages } from "../i18n";
import { ColorMenu } from "./ColorMenu";
import { hexOf } from "./paint";

interface ToolsProps {
  onText: () => void;
  onGroup: () => void;
  onUndo: (() => void) | null;
  onRedo: (() => void) | null;
  background: HexColor | null;
  onBackground: (color: HexColor | null, mark?: string) => void;
  t: Messages;
  /** At the start: what the mouse does. */
  drawing: ReactNode;
  pullPage?: ReactNode;
  /** What else goes on the board. */
  insert: ReactNode;
  /** At the end: what the screen around the board adds. */
  children?: ReactNode;
}

/** The bar over the board. */
export function Tools({ onText, onGroup, onUndo, onRedo, background, onBackground, t, drawing, pullPage, insert, children }: ToolsProps) {
  return (
    <div role="toolbar" aria-label={t.canvasTools} className="flex min-h-12 shrink-0 flex-wrap items-center gap-1 border-b border-border bg-card px-2 py-1.5">
      {drawing}
      {pullPage}
      <Tool name={t.addTextCard} Icon={TypeIcon} onClick={onText} withName />
      {insert}
      <Tool name={t.groupCards} Icon={GroupIcon} onClick={onGroup} withName />
      <Tool name={t.undo} keys="Ctrl+Z" Icon={Undo2Icon} onClick={onUndo} />
      <Tool name={t.redo} keys="Ctrl+Shift+Z" Icon={Redo2Icon} onClick={onRedo} />
      <ColorMenu
        name={t.canvasBackground}
        Icon={PaintBucketIcon}
        color={background}
        themeColor="--card"
        noneName={t.defaultBackground}
        onColor={(color, mark) => onBackground(color && hexOf(color), mark)}
        t={t}
      />
      <div className="ml-auto flex items-center gap-1">{children}</div>
    </div>
  );
}

interface SelectionToolsProps {
  /** `undefined`: the selected cards do not have the same. */
  color: CanvasColor | null | undefined;
  /** Null for arrows only. */
  onColor: ((color: CanvasColor | null, mark?: string) => void) | null;
  onEdit: (() => void) | null;
  /** With two cards. */
  onConnect: (() => void) | null;
  onRemove: () => void;
  t: Messages;
}

/** Over the board and not in the bar: the board never moves under the mouse when something is selected. */
export function SelectionTools({ color, onColor, onEdit, onConnect, onRemove, t }: SelectionToolsProps) {
  return (
    <div
      role="group"
      aria-label={t.selectionTools}
      className="absolute top-3 left-3 z-10 flex animate-born items-center gap-1 rounded-md border border-border bg-popover p-1"
    >
      {onColor && <ColorMenu name={t.cardColor} Icon={PaletteIcon} color={color} themeColor="--background" noneName={t.noColor} onColor={onColor} t={t} />}
      {onEdit && <Tool name={t.editText} Icon={PencilIcon} onClick={onEdit} />}
      {onConnect && <Tool name={t.connectCards} Icon={ArrowRightIcon} onClick={onConnect} />}
      <Tool name={t.delete} keys="Delete" Icon={Trash2Icon} onClick={onRemove} />
    </div>
  );
}

interface ToolProps {
  name: string;
  keys?: string;
  Icon: LucideIcon;
  /** Null: nothing to do now. */
  onClick: (() => void) | null;
  withName?: boolean;
}

export function Tool({ name, keys, Icon, onClick, withName = false }: ToolProps) {
  const parts = { "aria-label": name, "aria-keyshortcuts": keys?.replace("Ctrl", "Control"), disabled: !onClick, onClick: onClick ?? undefined };
  const hint = keys ? `${name} (${keys})` : name;
  if (withName) {
    return (
      <Button variant="ghost" title={hint} {...parts}>
        <Icon />
        {name}
      </Button>
    );
  }
  return (
    <IconButton hint={hint} {...parts}>
      <Icon />
    </IconButton>
  );
}
