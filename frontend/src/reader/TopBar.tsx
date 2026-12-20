import type { ReactNode } from "react";
import type { BookFormat, ReadingSettings } from "../contracts";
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
} from "./icons";
import { SettingsPopover } from "./SettingsPopover";

interface TopBarProps {
  title: string;
  chapter: string | null;
  panelOpen: boolean;
  onTogglePanel: () => void;
  searchOpen: boolean;
  onToggleSearch: () => void;
  format: BookFormat;
  settings: ReadingSettings;
  onSettings: (next: ReadingSettings) => void;
  bookmarked: boolean;
  onToggleBookmark: () => void;
  /** Null when a book of this format cannot have notes yet. */
  onAddNote: (() => void) | null;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  fullScreen: boolean;
  onToggleFullScreen: () => void;
  onClose: () => void;
  t: Messages;
}

/** UI-SPEC order: back, title · chapter, reading tools, then canvas, panel and full screen. */
export function TopBar(props: TopBarProps) {
  const { title, chapter, panelOpen, onTogglePanel, searchOpen, onToggleSearch, format, settings, onSettings, onClose, t } = props;
  const { bookmarked, onToggleBookmark, onAddNote, focusMode, onToggleFocusMode, fullScreen, onToggleFullScreen } = props;
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-base-300 px-2">
      <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
        <BackIcon />
        {t.library}
      </button>
      <div className="flex min-w-0 flex-1 items-baseline gap-2 px-2">
        <h1 className="truncate text-sm font-semibold" title={title}>
          {title}
        </h1>
        {chapter && (
          <p className="truncate text-sm text-muted" title={chapter}>
            <span aria-hidden="true">· </span>
            {chapter}
          </p>
        )}
      </div>
      {/* TODO(T22): language pair. */}
      <Toggle name={t.searchBook} keys="Ctrl+F" panel pressed={searchOpen} onClick={onToggleSearch}>
        <SearchIcon />
      </Toggle>
      {/* The zoom of a PDF is in its own bar. */}
      {format !== "pdf" && <SettingsPopover settings={settings} onSettings={onSettings} t={t} />}
      <Soon name={t.languagePair} t={t}>
        <LanguagesIcon />
      </Soon>
      <Toggle name={t.bookmark} keys="Ctrl+D" pressed={bookmarked} onClick={onToggleBookmark}>
        <BookmarkIcon />
      </Toggle>
      {onAddNote && (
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
      )}
      <span aria-hidden="true" className="mx-1 h-6 border-l border-base-300" />
      <Soon name={t.canvas} t={t}>
        <CanvasIcon />
      </Soon>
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
      className={`btn btn-square btn-sm ${pressed ? "btn-primary" : "btn-ghost"}`}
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
