import { ALargeSmallIcon, LibraryIcon, type LucideIcon, PanelRightIcon, SearchIcon, SparklesIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../components/ui/button";
import { IconButton } from "../components/ui/icon-button";
import type { Messages } from "../i18n";
import { type ReaderTool, ToolsMenu } from "./ToolsMenu";

interface TopBarProps {
  title: string;
  chapter: string | null;
  onClose: () => void;
  /** Back and forward between places. */
  history?: ReactNode;
  searchOpen: boolean;
  onToggleSearch: () => void;
  /** The "Aa" panel. */
  settingsOpen: boolean;
  onToggleSettings: () => void;
  /** The side panel shows the AI. */
  aiOpen: boolean;
  onToggleAi: () => void;
  panelOpen: boolean;
  onTogglePanel: () => void;
  /** Under "⋯". */
  tools: ReaderTool[];
  t: Messages;
}

/** Leaving and going back on the left, where the reader is in the middle, and the tools on the right. */
export function TopBar(props: TopBarProps) {
  const { title, chapter, onClose, history, tools, t } = props;
  return (
    <header className="@container border-b border-border">
      <div className="grid h-14 grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-2 px-3">
        <div className="flex items-center gap-0.5">
          <Button variant="ghost" className="h-9.5 px-2.5" onClick={onClose}>
            <LibraryIcon />
            <span className="@max-xl:sr-only">{t.library}</span>
          </Button>
          {history}
        </div>
        <div className="flex min-w-0 items-baseline gap-2">
          <h1 className="truncate text-sm font-medium" title={title}>
            {title}
          </h1>
          {chapter && (
            <p className="truncate text-sm text-muted-foreground @max-lg:hidden" title={chapter}>
              <span aria-hidden="true">· </span>
              {chapter}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-0.5">
          <Toggle name={t.searchBook} keys="Ctrl+F" Icon={SearchIcon} pressed={props.searchOpen} onClick={props.onToggleSearch} />
          <Toggle name={t.readingSettings} Icon={ALargeSmallIcon} pressed={props.settingsOpen} onClick={props.onToggleSettings} />
          <Toggle name={t.aiPanel} Icon={SparklesIcon} pressed={props.aiOpen} onClick={props.onToggleAi} />
          <Toggle name={t.sidePanel} Icon={PanelRightIcon} pressed={props.panelOpen} onClick={props.onTogglePanel} />
          <ToolsMenu tools={tools} t={t} />
        </div>
      </div>
    </header>
  );
}

interface ToggleProps {
  name: string;
  /** Its shortcut. */
  keys?: string;
  Icon: LucideIcon;
  pressed: boolean;
  onClick: () => void;
}

/** Opens and closes something in the place of the side panel. */
function Toggle({ name, keys, Icon, pressed, onClick }: ToggleProps) {
  return (
    <IconButton
      hint={keys ? `${name} (${keys})` : name}
      chosen={pressed}
      className="size-9.5 aria-pressed:text-active"
      aria-label={name}
      aria-keyshortcuts={keys?.replace("Ctrl", "Control")}
      aria-pressed={pressed}
      aria-controls="reader-panel"
      onClick={onClick}
    >
      <Icon className="size-4.5" />
    </IconButton>
  );
}
