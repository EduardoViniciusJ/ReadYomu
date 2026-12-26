import {
  type ComponentType,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  AiSettings,
  Backend,
  BookSummary,
  HighlightPlace,
  ReadingSettings,
  SearchHit,
  UiLanguage,
} from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { useAnnotationMenu } from "./annotations/useAnnotationMenu";
import { NotesPanel } from "./annotations/NotesPanel";
import { useAnnotations } from "./annotations/useAnnotations";
import { LinkDialog, webLink } from "./LinkDialog";
import { clampPanelWidth } from "./panelWidth";
import { inOrder } from "./position";
import { ReaderFooter } from "./ReaderFooter";
import { SearchPanel } from "./SearchPanel";
import { SettingsPanel } from "./SettingsPanel";
import { type SideTab, SidePanel } from "./SidePanel";
import { useAiPanelEntry, useAiSelection } from "./aiReading";
import { TerminalPanel, useChats } from "./terminal/TerminalPanel";
import { TopBar } from "./TopBar";
import type {
  BookLocation,
  BookViewControls,
  BookViewProps,
  TocItem,
} from "./types";
import { bookmarksOn, useBookmarks } from "./useBookmarks";
import { useCtrlWheel, zoomed } from "./useCtrlWheel";
import { useShortcuts } from "./useShortcuts";
import { BOOK_VIEWS } from "./views";

/** What shows in the place of the side panel. */
type Panel = "toc" | "search" | "settings";

const NO_AI: AiSettings = { last: null, paths: { claude: null, codex: null, opencode: null } };

interface ReaderProps {
  backend: Backend;
  book: BookSummary;
  language: UiLanguage;
  t: Messages;
  /** As saved; from here on, the reader changes them. */
  settings: ReadingSettings;
  onClose: () => void;
  /** Tests inject fake views. */
  views?: Record<BookSummary["format"], ComponentType<BookViewProps>>;
  /** The short notice of the terminal was read once. */
  terminalNoticeSeen?: boolean;
  onDismissTerminalNotice?: () => void;
  /** The AI programs: paths the user gave and the last one started. */
  ai?: AiSettings;
}

/** The reader frame: the same bar, panel and keys for every format; the view comes from BOOK_VIEWS. */
export function Reader({
  backend,
  book,
  language,
  t,
  settings: saved,
  onClose,
  views = BOOK_VIEWS,
  terminalNoticeSeen = false,
  onDismissTerminalNotice = () => {},
  ai = NO_AI,
}: ReaderProps) {
  const [toc, setToc] = useState<TocItem[] | null>(null);
  const [location, setLocation] = useState<BookLocation | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [panel, setPanel] = useState<Panel | null>("toc");
  const [sideTab, setSideTab] = useState<SideTab>("toc");
  // Here, not in the panel: hiding the panel keeps the shell; closing the book ends it.
  const chats = useChats(backend, book.id);
  const { settings, changeSettings, settingsError } = useSettings(
    backend,
    saved,
  );
  const windowWidth = useWindowWidth();
  // While the edge of the panel is dragged; saved only when it stops.
  const [liveWidth, setLiveWidth] = useState<number | null>(null);
  const panelWidth = clampPanelWidth(
    liveWidth ?? settings.sidePanelWidth,
    windowWidth,
  );
  // The last action that failed; the book stays open.
  const [actionError, setActionError] = useState<MessageKey | null>(null);
  const failed = useCallback(
    (reason: unknown) => setActionError(errorKey(reason)),
    [],
  );
  const { bookmarks, add, remove } = useBookmarks(backend, book.id, failed);
  const tellAi = useAiSelection(backend, book.id, book.format);
  const [focusMode, setFocusMode] = useState(false);
  const [fullScreen, setFullScreen] = useFullScreen(backend, failed);
  const [goToOpen, setGoToOpen] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const shownError = error ?? settingsError ?? actionError;
  const controls = useRef<BookViewControls | null>(null);
  // A failure is already told by the view.
  useAiPanelEntry(() => void controls.current?.savePosition().catch(() => {}));
  const page = useRef<HTMLElement>(null);
  const View = views[book.format];
  const annotations = useAnnotations(backend, book.id, failed);
  const annotationMenu = useAnnotationMenu({
    annotations,
    controls,
    format: book.format,
    t,
  });
  const { moveHighlight, loseHighlight } = annotations;
  const [lost, setLost] = useState(false);
  const onHighlightMoved = useCallback(
    (id: string, place: HighlightPlace) => void moveHighlight(id, place),
    [moveHighlight],
  );
  const onHighlightLost = useCallback(
    (id: string) => {
      setLost(true);
      void loseHighlight(id);
    },
    [loseHighlight],
  );
  const addNote = () => {
    setActionError(null);
    annotationMenu.writeHere(page.current);
  };

  const onReady = useCallback((items: TocItem[], next: BookViewControls) => {
    controls.current = next;
    setToc(items);
    // The second click of a double click that opened the book selects text here.
    document.getSelection()?.removeAllRanges();
  }, []);

  const showPanel = (next: Panel | null) => {
    if (panel === "search") controls.current?.clearMark();
    setPanel(next);
  };
  // "Aa" covers the panel for a moment: closing it brings that one back.
  const underSettings = useRef<Panel | null>(null);
  const toggleSettings = () => {
    setFocusMode(false);
    if (panel === "settings") return showPanel(underSettings.current);
    underSettings.current = focusMode ? null : panel;
    showPanel("settings");
  };
  const showHit = (hit: SearchHit, occurrence: number) =>
    controls.current?.show(hit, occurrence);

  const marked = location ? bookmarksOn(bookmarks, location.visible) : [];
  const toggleBookmark = () => {
    setActionError(null);
    const place = controls.current?.place();
    if (marked.length > 0) marked.forEach(({ id }) => void remove(id));
    else if (place) void add(place, location?.chapter ?? null);
  };
  const markReadUntilHere = async () => {
    setActionError(null);
    try {
      await controls.current?.savePosition();
      await backend.markReadUntilHere(book.id);
      return true;
    } catch (reason) {
      failed(reason);
      return false;
    }
  };
  const toggleFocusMode = () => {
    if (!focusMode && (panel === "search" || panel === "settings"))
      showPanel(null);
    setFocusMode(!focusMode);
  };
  // Links of other kinds (mail, files) do nothing.
  const onExternalLink = useCallback(
    (href: string) => setLink(webLink(href)),
    [],
  );
  const openLink = () => {
    setActionError(null);
    if (link) backend.openExternalLink(link).catch(failed);
    setLink(null);
  };

  useCtrlWheel((direction) => {
    const next = zoomed(settings, book.format, direction);
    if (
      next.fontSize !== settings.fontSize ||
      next.pdfZoom !== settings.pdfZoom
    )
      changeSettings(next);
  });

  useShortcuts({
    left: () => controls.current?.goLeft(),
    right: () => controls.current?.goRight(),
    search: () => showPanel("search"),
    goTo: () => setGoToOpen(location !== null && !link),
    bookmark: toggleBookmark,
    note: addNote,
    nextHighlight: annotationMenu.showNext,
    fullScreen: () => setFullScreen(!fullScreen),
    escape: () => {
      // The browser closes the dialog itself.
      if (link) return false;
      if (panel === "settings") showPanel(underSettings.current);
      else if (panel === "search") showPanel(null);
      else if (focusMode) setFocusMode(false);
      else if (fullScreen) setFullScreen(false);
      else return false;
      return true;
    },
  });

  return (
    <div
      data-focus-mode={focusMode || undefined}
      className="relative flex h-screen flex-col bg-base-100 text-base-content"
    >
      <div className={focusMode ? "hidden-bar" : "shrink-0"}>
        <TopBar
          title={book.title}
          chapter={location?.chapter ?? null}
          panelOpen={panel === "toc" && !focusMode}
          onTogglePanel={() => {
            // The panel would not show in focus mode.
            setFocusMode(false);
            showPanel(panel === "toc" && !focusMode ? null : "toc");
          }}
          searchOpen={panel === "search"}
          onToggleSearch={() => showPanel(panel === "search" ? null : "search")}
          format={book.format}
          settingsOpen={panel === "settings"}
          onToggleSettings={toggleSettings}
          bookmarked={marked.length > 0}
          onToggleBookmark={toggleBookmark}
          onAddNote={addNote}
          focusMode={focusMode}
          onToggleFocusMode={toggleFocusMode}
          fullScreen={fullScreen}
          onToggleFullScreen={() => setFullScreen(!fullScreen)}
          onClose={onClose}
          t={t}
        />
      </div>
      <div className="flex min-h-0 flex-1">
        <main ref={page} className="relative flex min-w-0 flex-1 flex-col">
          {shownError && (
            <p role="alert" className="px-6 pt-4 text-error">
              {t[shownError]}
            </p>
          )}
          {lost && (
            <p
              role="status"
              className="flex items-center gap-2 px-6 pt-2 text-sm"
            >
              {t.highlightLost}
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => setLost(false)}
              >
                {t.close}
              </button>
            </p>
          )}
          {!toc && !error && (
            <p className="absolute inset-x-0 top-4 text-center text-sm text-muted">
              {t.openingBook}
            </p>
          )}
          <View
            backend={backend}
            book={book}
            t={t}
            settings={settings}
            onSettings={changeSettings}
            onReady={onReady}
            onToc={setToc}
            onLocation={setLocation}
            onError={setError}
            onExternalLink={onExternalLink}
            highlights={annotations.highlights}
            notes={annotations.notes}
            onSelection={(selection) => {
              annotationMenu.onSelection(selection);
              tellAi(selection);
            }}
            onAnnotation={annotationMenu.onAnnotation}
            onHighlightMoved={onHighlightMoved}
            onHighlightLost={onHighlightLost}
          />
          {(!focusMode || goToOpen) && (
            <ReaderFooter
              location={location}
              focusMode={focusMode}
              language={language}
              goToOpen={goToOpen}
              onGoToOpen={setGoToOpen}
              onGoToPage={(typed) => controls.current?.goToPage(typed) ?? false}
              onGoToProgress={
                book.format === "pdf"
                  ? null
                  : (progress) => controls.current?.goToProgress?.(progress)
              }
              onReadUntilHere={markReadUntilHere}
              t={t}
            />
          )}
        </main>
        {panel === "settings" && (
          <SettingsPanel
            settings={settings}
            onSettings={changeSettings}
            onClose={toggleSettings}
            t={t}
          />
        )}
        {panel === "search" && (
          <SearchPanel
            backend={backend}
            book={book}
            onShow={showHit}
            onClose={() => showPanel(null)}
            t={t}
          />
        )}
        {panel === "toc" && !focusMode && (
          <SidePanel
            tab={sideTab}
            onTab={setSideTab}
            ai={
              <TerminalPanel
                chats={chats}
                backend={backend}
                bookId={book.id}
                ai={ai}
                noticeSeen={terminalNoticeSeen}
                onDismissNotice={onDismissTerminalNotice}
                t={t}
              />
            }
            noteCount={annotations.highlights.length + annotations.notes.length}
            notes={
              <NotesPanel
                format={book.format}
                highlights={annotations.highlights}
                notes={annotations.notes}
                onGoTo={(place) => controls.current?.goToPlace(place)}
                onExport={() => backend.exportNotesMarkdown(book.id)}
                t={t}
              />
            }
            toc={toc}
            currentHref={location?.tocHref ?? null}
            approximatePages={location?.page?.approximate ?? false}
            onGoTo={(href) => controls.current?.goTo(href)}
            bookmarks={bookmarks}
            onBookmark={(bookmark) => controls.current?.goToPlace(bookmark)}
            onRemoveBookmark={(id) => void remove(id)}
            width={panelWidth}
            windowWidth={windowWidth}
            onWidth={setLiveWidth}
            onWidthSaved={(width) => {
              setLiveWidth(width);
              if (width !== settings.sidePanelWidth)
                changeSettings({ ...settings, sidePanelWidth: width });
            }}
            t={t}
          />
        )}
      </div>
      {annotationMenu.menu}
      {link && (
        <LinkDialog
          url={link}
          onOpen={openLink}
          onClose={() => setLink(null)}
          t={t}
        />
      )}
    </div>
  );
}

/** The page changes at once; the disk follows. Only the last failure matters, so a new change clears it. */
function useWindowWidth() {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return width;
}

function useSettings(backend: Backend, saved: ReadingSettings) {
  const [settings, setSettings] = useState(saved);
  const [settingsError, setSettingsError] = useState<MessageKey | null>(null);
  const save = useMemo(
    () => inOrder((next: ReadingSettings) => backend.setReadingSettings(next)),
    [backend],
  );
  const changeSettings = useCallback(
    (next: ReadingSettings) => {
      setSettings(next);
      setSettingsError(null);
      save(next).catch((reason: unknown) => setSettingsError(errorKey(reason)));
    },
    [save],
  );
  return { settings, changeSettings, settingsError };
}

/** The whole screen for the window, until the reader closes. */
function useFullScreen(backend: Backend, onError: (reason: unknown) => void) {
  const [on, setOn] = useState(false);
  const current = useRef(on);
  current.current = on;
  const change = useCallback(
    (next: boolean) =>
      void backend.setFullScreen(next).then(() => setOn(next), onError),
    [backend, onError],
  );
  useEffect(
    () => () => {
      if (current.current) backend.setFullScreen(false).catch(() => {});
    },
    [backend],
  );
  return [on, change] as const;
}
