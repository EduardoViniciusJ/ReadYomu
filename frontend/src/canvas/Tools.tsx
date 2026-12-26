import type { ReactNode } from "react";
import type { CanvasColor, HexColor } from "../contracts";
import type { Messages } from "../i18n";
import { EditIcon, TrashIcon } from "../library/icons";
import { PaletteIcon } from "../reader/icons";
import { ColorMenu } from "./ColorMenu";
import { ArrowIcon, FillIcon, GroupIcon, RedoIcon, TextIcon, UndoIcon } from "./icons";
import { hexOf } from "./paint";

interface ToolsProps {
  onText: () => void;
  onGroup: () => void;
  onUndo: (() => void) | null;
  onRedo: (() => void) | null;
  background: HexColor | null;
  onBackground: (color: HexColor | null, mark?: string) => void;
  t: Messages;
  /** At the end: what the screen around the board adds. */
  children?: ReactNode;
}

/** The bar over the board. */
export function Tools({ onText, onGroup, onUndo, onRedo, background, onBackground, t, children }: ToolsProps) {
  return (
    <div role="toolbar" aria-label={t.canvasTools} className="flex min-h-12 shrink-0 flex-wrap items-center gap-1 border-b border-base-300 bg-secondary px-2 py-1.5">
      <Tool name={t.addTextCard} Icon={TextIcon} onClick={onText} withName />
      <Tool name={t.groupCards} Icon={GroupIcon} onClick={onGroup} withName />
      <Tool name={t.undo} keys="Ctrl+Z" Icon={UndoIcon} onClick={onUndo} />
      <Tool name={t.redo} keys="Ctrl+Shift+Z" Icon={RedoIcon} onClick={onRedo} />
      <ColorMenu
        name={t.canvasBackground}
        Icon={FillIcon}
        color={background}
        themeColor="--color-base-200"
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
      className="absolute top-3 left-3 z-10 flex animate-born items-center gap-1 rounded-field border border-control bg-base-100 p-1"
    >
      {onColor && <ColorMenu name={t.cardColor} Icon={PaletteIcon} color={color} themeColor="--color-base-100" noneName={t.noColor} onColor={onColor} t={t} />}
      {onEdit && <Tool name={t.editText} Icon={EditIcon} onClick={onEdit} />}
      {onConnect && <Tool name={t.connectCards} Icon={ArrowIcon} onClick={onConnect} />}
      <Tool name={t.delete} keys="Delete" Icon={TrashIcon} onClick={onRemove} />
    </div>
  );
}

interface ToolProps {
  name: string;
  keys?: string;
  Icon: () => ReactNode;
  /** Null: nothing to do now. */
  onClick: (() => void) | null;
  withName?: boolean;
}

export function Tool({ name, keys, Icon, onClick, withName = false }: ToolProps) {
  return (
    <button
      type="button"
      className={`btn btn-ghost btn-sm ${withName ? "" : "btn-square"}`}
      aria-label={name}
      title={keys ? `${name} (${keys})` : name}
      aria-keyshortcuts={keys?.replace("Ctrl", "Control")}
      disabled={!onClick}
      onClick={onClick ?? undefined}
    >
      <Icon />
      {withName && name}
    </button>
  );
}
