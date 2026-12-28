import { ALargeSmallIcon, ArrowLeftIcon, BookmarkIcon, GaugeIcon, LanguagesIcon, MaximizeIcon, PanelRightIcon, SearchIcon, ShapesIcon, StickyNoteIcon, Volume2Icon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../components/ui/button";
import { IconButton } from "../components/ui/icon-button";
import type { Messages } from "../i18n";

interface TopBarProps {
  title: string;
  chapter: string | null;
  canvasOpen: boolean;
  onToggleCanvas: () => void;
  panelOpen: boolean;
  onTogglePanel: () => void;
  searchOpen: boolean;
  onToggleSearch: () => void;
  /** The "Aa" panel. */
  settingsOpen: boolean;
  onToggleSettings: () => void;
  bookmarked: boolean;
  onToggleBookmark: () => void;
  onAddNote: () => void;
  fullScreen: boolean;
  onToggleFullScreen: () => void;
  /** The bar to read aloud. */
  readingAloud: boolean;
  /** Why it cannot read this book; the button then looks off and the bar says it. */
  noVoice: string | null;
  onToggleReadAloud: () => void;
  /** Null for a book it cannot read one word at a time. */
  onSpeedReading: (() => void) | null;
  onClose: () => void;
  /** Back and forward between places. */
  history?: ReactNode;
  t: Messages;
}

/** UI-SPEC order: back, title · chapter, reading tools, then canvas, panel and full screen. */
export function TopBar(props: TopBarProps) {
  const { title, chapter, panelOpen, onTogglePanel, searchOpen, onToggleSearch, settingsOpen, onToggleSettings, onClose, t } = props;
  const { readingAloud, noVoice, onToggleReadAloud, onSpeedReading } = props;
  const { bookmarked, onToggleBookmark, onAddNote, fullScreen, onToggleFullScreen, canvasOpen, onToggleCanvas } = props;
  return (
    <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border bg-card px-3">
      <Button variant="ghost" onClick={onClose}>
        <ArrowLeftIcon />
        {t.library}
      </Button>
      {props.history}
      <div className="flex min-w-0 flex-1 items-baseline gap-2 px-2">
        <h1 className="truncate text-sm font-medium" title={title}>
          {title}
        </h1>
        {chapter && (
          <p className="truncate text-sm text-muted-foreground" title={chapter}>
            <span aria-hidden="true">· </span>
            {chapter}
          </p>
        )}
      </div>
      {/* TODO(T22): language pair. */}
      <Toggle name={t.searchBook} keys="Ctrl+F" panel pressed={searchOpen} onClick={onToggleSearch}>
        <SearchIcon />
      </Toggle>
      <Toggle name={t.readingSettings} panel pressed={settingsOpen} onClick={onToggleSettings}>
        <ALargeSmallIcon />
      </Toggle>
      <Soon name={t.languagePair} t={t}>
        <LanguagesIcon />
      </Soon>
      {/* Not `disabled`: it still opens, to say how to get a voice. */}
      <IconButton
        hint={noVoice ?? t.readAloud}
        chosen={readingAloud}
        className={noVoice ? "opacity-50" : undefined}
        aria-label={t.readAloud}
        aria-description={noVoice ?? undefined}
        aria-pressed={readingAloud}
        onClick={onToggleReadAloud}
      >
        <Volume2Icon />
      </IconButton>
      {onSpeedReading && (
        <IconButton aria-label={t.speedReading} onClick={onSpeedReading}>
          <GaugeIcon />
        </IconButton>
      )}
      <Toggle name={t.bookmark} keys="Ctrl+D" pressed={bookmarked} onClick={onToggleBookmark}>
        <BookmarkIcon />
      </Toggle>
      <IconButton
        hint={`${t.noteHere} (Ctrl+M)`}
        aria-label={t.noteHere}
        aria-keyshortcuts="Control+M"
        onClick={onAddNote}
      >
        <StickyNoteIcon />
      </IconButton>
      <span aria-hidden="true" className="mx-1 h-6 border-l border-border" />
      <Toggle name={t.canvas} pressed={canvasOpen} onClick={onToggleCanvas}>
        <ShapesIcon />
      </Toggle>
      <Toggle name={t.sidePanel} panel pressed={panelOpen} onClick={onTogglePanel}>
        <PanelRightIcon />
      </Toggle>
      <Toggle name={t.fullScreen} keys="F11" pressed={fullScreen} onClick={onToggleFullScreen}>
        <MaximizeIcon />
      </Toggle>
    </header>
  );
}

interface ToggleProps {
  name: string;
  /** Its shortcut. */
  keys?: string;
  /** Opens and closes something in the place of the side panel. */
  panel?: boolean;
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}

function Toggle({ name, keys, panel, pressed, onClick, children }: ToggleProps) {
  return (
    <IconButton
      hint={keys ? `${name} (${keys})` : name}
      chosen={pressed}
      aria-label={name}
      aria-keyshortcuts={keys?.replace("Ctrl", "Control")}
      aria-pressed={pressed}
      aria-controls={panel ? "reader-panel" : undefined}
      onClick={onClick}
    >
      {children}
    </IconButton>
  );
}

/** A tool that exists in the layout but not yet in the app. */
function Soon({ name, t, children }: { name: string; t: Messages; children: ReactNode }) {
  return (
    <IconButton hint={`${name} · ${t.comingSoon}`} disabled aria-label={name}>
      {children}
    </IconButton>
  );
}
