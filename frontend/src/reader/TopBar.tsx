import type { ReactNode } from "react";
import type { Messages } from "../i18n";
import { SearchIcon } from "../library/icons";
import {
  BackIcon,
  BookmarkIcon,
  CanvasIcon,
  FocusIcon,
  FullScreenIcon,
  LanguagesIcon,
  NoteIcon,
  PanelIcon,
  SettingsIcon,
  SpeakerIcon,
} from "./icons";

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
  focusMode: boolean;
  onToggleFocusMode: () => void;
  fullScreen: boolean;
  onToggleFullScreen: () => void;
  /** The bar to read aloud. */
  readingAloud: boolean;
  /** Why it cannot read this book; the button then looks off and the bar says it. */
  noVoice: string | null;
  onToggleReadAloud: () => void;
  onClose: () => void;
  t: Messages;
}

/** UI-SPEC order: back, title · chapter, reading tools, then canvas, panel and full screen. */
export function TopBar(props: TopBarProps) {
  const { title, chapter, panelOpen, onTogglePanel, searchOpen, onToggleSearch, settingsOpen, onToggleSettings, onClose, t } = props;
  const { readingAloud, noVoice, onToggleReadAloud } = props;
  const { bookmarked, onToggleBookmark, onAddNote, focusMode, onToggleFocusMode, fullScreen, onToggleFullScreen, canvasOpen, onToggleCanvas } = props;
  return (
    <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border bg-card px-3">
      <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
        <BackIcon />
        {t.library}
      </button>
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
        <SettingsIcon />
      </Toggle>
      <Soon name={t.languagePair} t={t}>
        <LanguagesIcon />
      </Soon>
      {/* Not `disabled`: it still opens, to say how to get a voice. */}
      <button
        type="button"
        className={`btn btn-square btn-ghost btn-sm ${readingAloud ? "btn-chosen" : ""} ${noVoice ? "opacity-40" : ""}`}
        aria-label={t.readAloud}
        aria-description={noVoice ?? undefined}
        title={noVoice ?? t.readAloud}
        aria-pressed={readingAloud}
        onClick={onToggleReadAloud}
      >
        <SpeakerIcon />
      </button>
      <Toggle name={t.bookmark} keys="Ctrl+D" pressed={bookmarked} onClick={onToggleBookmark}>
        <BookmarkIcon />
      </Toggle>
      <button
        type="button"
        className="btn btn-square btn-ghost btn-sm"
        aria-label={t.noteHere}
        title={`${t.noteHere} (Ctrl+M)`}
        aria-keyshortcuts="Control+M"
        onClick={onAddNote}
      >
        <NoteIcon />
      </button>
      <span aria-hidden="true" className="mx-1 h-6 border-l border-border" />
      <Toggle name={t.canvas} pressed={canvasOpen} onClick={onToggleCanvas}>
        <CanvasIcon />
      </Toggle>
      <Toggle name={t.sidePanel} panel pressed={panelOpen} onClick={onTogglePanel}>
        <PanelIcon />
      </Toggle>
      <Toggle name={t.focusMode} pressed={focusMode} onClick={onToggleFocusMode}>
        <FocusIcon />
      </Toggle>
      <Toggle name={t.fullScreen} keys="F11" pressed={fullScreen} onClick={onToggleFullScreen}>
        <FullScreenIcon />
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
    <button
      type="button"
      className={`btn btn-square btn-ghost btn-sm ${pressed ? "btn-chosen" : ""}`}
      aria-label={name}
      title={keys ? `${name} (${keys})` : name}
      aria-keyshortcuts={keys?.replace("Ctrl", "Control")}
      aria-pressed={pressed}
      aria-controls={panel ? "reader-panel" : undefined}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** A tool that exists in the layout but not yet in the app. */
function Soon({ name, t, children }: { name: string; t: Messages; children: ReactNode }) {
  return (
    <button type="button" disabled className="btn btn-square btn-ghost btn-sm" aria-label={name} title={`${name} · ${t.comingSoon}`}>
      {children}
    </button>
  );
}
