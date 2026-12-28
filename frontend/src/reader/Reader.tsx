import { MaximizeIcon, PanelLeftIcon, XIcon } from "lucide-react";
import { type ComponentType, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import type {
  AiSettings,
  Backend,
  BookSummary,
  ComfortSettings,
  HighlightPlace,
  ReadingSettings,
  SearchHit,
  SpeechSettings,
  UiLanguage,
} from "../contracts";
import { useScreenCommands } from "../commands/screen";
import { errorKey } from "../errors";
import type { MessageKey, Messages } from "../i18n";
import { BoardEdge } from "../canvas/BoardEdge";
import { boardWidth, MIN_BOARD, MIN_BOOK } from "../canvas/boardWidth";
import { CanvasPane } from "../canvas/CanvasPane";
import { Tool } from "../canvas/Tools";
import { PullPage } from "../canvas/PullButtons";
import { useCanvas } from "../canvas/useCanvas";
import { usePulls } from "../canvas/usePulls";
import { useAnnotationMenu } from "./annotations/useAnnotationMenu";
import { NotesPanel } from "./annotations/NotesPanel";
import { useAnnotations } from "./annotations/useAnnotations";
import { NO_COMFORT } from "./comfort/defaults";
import { ReadingRuler } from "./comfort/ReadingRuler";
import { useComfort } from "./comfort/useComfort";
import { WarmLight } from "./comfort/WarmLight";
import { FootnotePopover } from "./FootnotePopover";
import { HighlightCounter } from "./highlightNav/HighlightCounter";
import { ProgressMarks } from "./highlightNav/ProgressMarks";
import { useHighlightNav } from "./highlightNav/useHighlightNav";
import { LinkDialog, webLink } from "./LinkDialog";
import { NotebookPanel } from "./notebook/NotebookPanel";
import { useNotebook } from "./notebook/useNotebook";
import { clampPanelWidth, DEFAULT_PANEL_WIDTH, MIN_PANEL_WIDTH } from "./panelWidth";
import { ReaderFooter } from "./ReaderFooter";
import { SearchPanel } from "./SearchPanel";
import { SettingsPanel } from "./settings/SettingsPanel";
import { pausingOnMove } from "./speech/pausingOnMove";
import { type SpeechEngine, systemSpeech } from "./speech/types";
import { useReaderSpeech } from "./speech/useReaderSpeech";
import { useSpeedReading } from "./speed/useSpeedReading";
import { type SideTab, SidePanel } from "./SidePanel";
import { useAiPanelEntry, useAiSelection } from "./aiReading";
import { usePassageRequests } from "./annotations/usePassageRequests";
import { TerminalPanel, useChats } from "./terminal/TerminalPanel";
import { TopBar } from "./TopBar";
import type {
  BookLocation,
  BookPlace,
  BookViewControls,
  BookViewProps,
  StartAt,
  ShownFootnote,
  TocItem,
} from "./types";
import { bookmarksOn, useBookmarks } from "./useBookmarks";
import { useChapterTime } from "./useChapterTime";
import { useCtrlWheel, resized } from "./useCtrlWheel";
import { HistoryButtons, useMouseHistory, usePlaceHistory } from "./usePlaceHistory";
import { useReaderSettings } from "./useReaderSettings";
import { useShortcuts } from "./useShortcuts";
import { useFullScreen, useWindowWidth } from "./useWindow";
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
  /** The search result to show once the book opens, in the place of where the user stopped. */
  startAt?: StartAt | null;
  /** Speed and voices to read aloud, as saved. */
  speech?: SpeechSettings;
  /** Ruler, warm light and reminder to rest, as saved. */
  comfort?: ComfortSettings;
  /** Tests inject fake voices. */
  engine?: SpeechEngine | null;
  /** Goes there instead of where the reading stopped. */
  startPlace?: Omit<BookPlace, "quote">;
}

const NO_SPEECH: SpeechSettings = { rate: 100, voices: {} };
const SYSTEM_SPEECH = systemSpeech();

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
  startAt = null,
  speech = NO_SPEECH,
  comfort: savedComfort = NO_COMFORT,
  engine = SYSTEM_SPEECH,
  startPlace,
}: ReaderProps) {
  const [toc, setToc] = useState<TocItem[] | null>(null);
  const [location, setLocation] = useState<BookLocation | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [panel, setPanel] = useState<Panel | null>("toc");
  const [sideTab, setSideTab] = useState<SideTab>("toc");
  // Here, not in the panel: hiding the panel keeps the shell; closing the book ends it.
  const chats = useChats(backend, book.id);
  const { settings, changeSettings, settingsError } = useReaderSettings(
    backend,
    saved,
  );
  const { comfort, changeComfort, comfortError } = useComfort(backend, savedComfort);
  const windowWidth = useWindowWidth();
  // While the edge of the panel is dragged; saved only when it stops.
  const [liveWidth, setLiveWidth] = useState<number | null>(null);
  // The board of the book: beside it, or over it with the book still open under it.
  const [canvasView, setCanvasView] = useState<"side" | "full" | null>(null);
  const [wantedBoard, setWantedBoard] = useState<number | null>(null);
  // Without room for the three, the panel goes over the board.
  const least = MIN_BOOK + MIN_BOARD;
  const panelOver = canvasView !== null && windowWidth - MIN_PANEL_WIDTH < least;
  const beside = canvasView !== null && !panelOver;
  const panelWidth = clampPanelWidth(
    liveWidth ?? settings.sidePanelWidth,
    beside ? windowWidth - MIN_BOARD : windowWidth,
  );
  // The last action that failed; the book stays open.
  const [actionError, setActionError] = useState<MessageKey | null>(null);
  const failed = useCallback(
    (reason: unknown) => setActionError(errorKey(reason)),
    [],
  );
  const { bookmarks, add, remove } = useBookmarks(backend, book.id, failed);
  const notebook = useNotebook(backend, book.id, failed);
  const tellAi = useAiSelection(backend, book.id, book.format);
  const [fullScreen, setFullScreen] = useFullScreen(backend, failed);
  const [goToOpen, setGoToOpen] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [footnote, setFootnote] = useState<ShownFootnote | null>(null);
  const closeFootnote = useCallback(() => {
    setFootnote(null);
    controls.current?.focus();
  }, []);
  const { chapterSeconds, bookSeconds } = useChapterTime(backend, book.id, location);
  const controls = useRef<BookViewControls | null>(null);
  // A failure is already told by the view.
  usePassageRequests(backend, book.id, controls);
  useAiPanelEntry(() => void controls.current?.savePosition().catch(() => {}));
  const page = useRef<HTMLElement>(null);
  const View = views[book.format];
  const annotations = useAnnotations(backend, book.id, failed);
  const { board, boardRef, pullPassage, pullPage } = usePulls({
    store: backend,
    book,
    controls,
    location,
    open: canvasView !== null,
    onOpen: () => showCanvas("side"),
    onError: failed,
  });
  const annotationMenu = useAnnotationMenu({
    annotations,
    controls,
    format: book.format,
    onPull: pullPassage,
    t,
  });
  const { moveHighlight, loseHighlight } = annotations;
  const canvas = useCanvas(backend, book.id, canvasView !== null, annotations.highlights, annotations.notes);
  // With the board open, its own message is on it.
  const unsaved = canvas.problem?.kind === "save" || canvas.problem?.key === "canvasUndone";
  const canvasError = canvasView === null && unsaved ? canvas.problem?.key : null;
  const shownError = error ?? settingsError ?? comfortError ?? actionError ?? canvasError;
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

  const readAloud = useReaderSpeech({
    backend,
    engine,
    saved: speech,
    bookId: book.id,
    bookLanguage: book.language,
    language,
    source: () => controls.current?.speech,
    onError: failed,
    t,
  });
  const nav = useHighlightNav({
    highlights: annotations.highlights,
    notes: annotations.notes,
    bookmarks,
    location,
    controls,
    ready: toc !== null,
    onLeave: () => {
      uncover();
      annotationMenu.dismiss();
    },
    onMark: () => history.leaving(),
  });
  const speedReading = useSpeedReading({ controls, annotations, settings, onSettings: changeSettings, error: shownError, t });
  /** The user went to another place: the voice, speed reading and the jumps start from there. */
  const moved = () => {
    readAloud.moved();
    speedReading.moved();
    nav.forget();
  };
  const userMoved = useRef(moved);
  userMoved.current = moved;

  const history = usePlaceHistory();
  const { remember, arrived } = history;
  const onLocation = useCallback(
    (next: BookLocation) => {
      setLocation(next);
      arrived();
    },
    [arrived],
  );
  const start = useRef(startPlace);
  const onReady = useCallback((items: TocItem[], next: BookViewControls) => {
    controls.current = remember(pausingOnMove(next, () => userMoved.current()));
    if (start.current) controls.current.goToPlace(start.current);
    start.current = undefined;
    setToc(items);
    // The second click of a double click that opened the book selects text here.
    document.getSelection()?.removeAllRanges();
  }, [remember]);

  // After the view reported where the user stopped: this is a jump, not reading.
  const pending = useRef(startAt);
  const [startMarked, setStartMarked] = useState(false);
  const opened = toc !== null;
  useEffect(() => {
    if (!opened || !pending.current) return;
    const { hit, occurrence } = pending.current;
    pending.current = null;
    controls.current?.show(hit, occurrence);
    setStartMarked(true);
  }, [opened]);

  // What the command palette asked to search; a new number searches again.
  const [asked, setAsked] = useState({ query: "", turn: 0 });
  const showPanel = (next: Panel | null) => {
    if (panel === "search") controls.current?.clearMark();
    // The palette's query is searched once: the panel opens empty the next time.
    if (next !== "search") setAsked(({ turn }) => ({ query: "", turn }));
    setPanel(next);
  };
  const showCanvas = (next: typeof canvasView) => {
    setCanvasView(next);
    if (next === null) return;
    if (canvasView === null && windowWidth - MIN_PANEL_WIDTH < least) showPanel(null);
  };
  /** Whatever happens in the book has to be seen: the board stops covering it. */
  const uncover = useCallback(() => setCanvasView((view) => view && "side"), []);
  const goToPassage = useCallback(
    (place: Omit<BookPlace, "quote">) => {
      uncover();
      controls.current?.goToPlace(place);
    },
    [uncover],
  );
  const goFromBoard = useCallback(
    (place: Omit<BookPlace, "quote">) => {
      goToPassage(place);
      // On the board, the keys to come back would be the board's.
      controls.current?.focus();
    },
    [goToPassage],
  );
  // "Aa" covers the panel for a moment: closing it brings that one back.
  const underSettings = useRef<Panel | null>(null);
  const toggleSettings = () => {
    if (panel === "settings") return showPanel(underSettings.current);
    underSettings.current = panel;
    showPanel("settings");
  };
  const showHit = (hit: SearchHit, occurrence: number) => {
    uncover();
    controls.current?.show(hit, occurrence);
  };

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
    // A PDF zooms from the size on screen, which only its view knows.
    if (book.format === "pdf") return controls.current?.zoom?.(direction);
    const next = resized(settings, direction);
    if (next.fontSize !== settings.fontSize) changeSettings(next);
  });

  const openTab = (tab: SideTab) => {
    showPanel("toc");
    setSideTab(tab);
  };
  useScreenCommands({
    kind: "reader",
    toc: toc ?? [],
    goTo: (href) => {
      uncover();
      controls.current?.goTo(href);
      controls.current?.focus();
    },
    search: (query) => {
      if (query) setAsked((last) => ({ query, turn: last.turn + 1 }));
      showPanel("search");
    },
    openTab,
  });

  /** The board is over the book: its keys wait. */
  const covered = canvasView === "full";
  const uncovered = (action: () => void) => () => {
    if (!speedReading.open) action();
  };
  const inBook = (action: () => void) =>
    uncovered(() => {
      if (!covered) action();
    });
  const goBack = () => {
    uncover();
    history.back();
  };
  const goForward = () => {
    uncover();
    history.forward();
  };
  useMouseHistory(inBook(goBack), inBook(goForward));
  const besidePanel = panel === null || panelOver ? 0 : panel === "toc" ? panelWidth : DEFAULT_PANEL_WIDTH;
  const space = windowWidth - besidePanel;
  const canvasWidth = boardWidth(wantedBoard, space);

  useShortcuts({
    // Speed reading has a use of its own for this key.
    left: speedReading.open ? () => false : inBook(() => controls.current?.goLeft()),
    right: inBook(() => controls.current?.goRight()),
    back: inBook(goBack),
    forward: inBook(goForward),
    search: uncovered(() => showPanel("search")),
    goTo: inBook(() => setGoToOpen(location !== null && !link)),
    bookmark: inBook(toggleBookmark),
    note: inBook(addNote),
    nextHighlight: inBook(annotationMenu.showNext),
    prevBookHighlight: inBook(() => nav.jump(-1)),
    nextBookHighlight: inBook(() => nav.jump(1)),
    fullScreen: () => setFullScreen(!fullScreen),
    escape: () => {
      // The browser closes the dialog itself.
      if (link || speedReading.open) return false;
      if (panel === "settings") showPanel(underSettings.current);
      else if (panel === "search") showPanel(null);
      else if (readAloud.open) readAloud.close();
      else if (startMarked) {
        controls.current?.clearMark();
        setStartMarked(false);
      } else if (covered) setCanvasView("side");
      else if (fullScreen) setFullScreen(false);
      else return false;
      return true;
    },
  });

  return (
    <div className="relative flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <div className="shrink-0" inert={speedReading.open}>
        <TopBar
          title={book.title}
          chapter={location?.chapter ?? null}
          canvasOpen={canvasView !== null}
          onToggleCanvas={() => showCanvas(canvasView === null ? "side" : null)}
          panelOpen={panel === "toc"}
          onTogglePanel={() => {
            showPanel(panel === "toc" ? null : "toc");
            // There it is to take highlights and notes to the board.
            if (panelOver && panel !== "toc") setSideTab("notes");
          }}
          searchOpen={panel === "search"}
          onToggleSearch={() => showPanel(panel === "search" ? null : "search")}
          settingsOpen={panel === "settings"}
          onToggleSettings={toggleSettings}
          bookmarked={marked.length > 0}
          onToggleBookmark={toggleBookmark}
          onAddNote={() => {
            uncover();
            addNote();
          }}
          fullScreen={fullScreen}
          onToggleFullScreen={() => setFullScreen(!fullScreen)}
          readingAloud={readAloud.open}
          noVoice={readAloud.missing}
          onToggleReadAloud={() => {
            // Both mark the sentence on the page.
            speedReading.moved();
            readAloud.toggle();
          }}
          onSpeedReading={
            book.format === "pdf"
              ? null
              : () => {
                  uncover();
                  readAloud.close();
                  speedReading.start();
                }
          }
          onClose={onClose}
          history={<HistoryButtons history={history} onBack={goBack} onForward={goForward} t={t} />}
          t={t}
        />
      </div>
      <div
        inert={speedReading.open}
        className={`relative flex min-h-0 flex-1 ${panelOver ? "[&>#reader-panel]:absolute [&>#reader-panel]:inset-y-0 [&>#reader-panel]:right-0 [&>#reader-panel]:z-20" : ""}`}
      >
        <main
          ref={page}
          inert={covered}
          className="relative flex min-w-0 flex-1 flex-col"
          // Scrolling a PDF by hand; Ctrl+wheel only zooms.
          onWheel={(event) => !event.ctrlKey && moved()}
        >
          {shownError && (
            <p role="alert" className="px-6 pt-4 text-destructive">
              {t[shownError]}
            </p>
          )}
          {lost && (
            <p
              role="status"
              className="flex items-center gap-2 px-6 pt-2 text-sm"
            >
              {t.highlightLost}
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setLost(false)}
              >
                {t.close}
              </Button>
            </p>
          )}
          {!toc && !error && (
            <p className="absolute inset-x-0 top-4 text-center text-sm text-muted-foreground">
              {t.openingBook}
            </p>
          )}
          <ReadingRuler ruler={comfort.ruler}>
            {(onPointer) => (
              <View
                backend={backend}
                book={book}
                t={t}
                settings={settings}
                onSettings={changeSettings}
                onReady={onReady}
                onToc={setToc}
                onLocation={onLocation}
                onError={setError}
                onExternalLink={onExternalLink}
                highlights={annotations.highlights}
                notes={annotations.notes}
                onSelection={(selection) => {
                  annotationMenu.onSelection(selection);
                  tellAi(selection);
                }}
                onFootnote={setFootnote}
                onMoved={moved}
                onLeaving={history.leaving}
                onAnnotation={annotationMenu.onAnnotation}
                onHighlightMoved={onHighlightMoved}
                onHighlightLost={onHighlightLost}
                onPointer={onPointer}
              />
            )}
          </ReadingRuler>
          {readAloud.bar}
          <div className="shrink-0">
            <ReaderFooter
              location={location}
              chapterSeconds={chapterSeconds}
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
              marks={<ProgressMarks clusters={nav.clusters} highlights={annotations.highlights} onGo={nav.goToMark} t={t} />}
              extra={
                nav.any && <HighlightCounter {...nav.counter} color={nav.color} onColor={nav.setColor} onJump={nav.jump} t={t} />
              }
              t={t}
            />
          </div>
        </main>
        {canvasView && (
          // In full it only grows over the book, which keeps its width and its pages.
          <section aria-label={t.canvas} className={`shrink-0 ${covered ? "" : "relative"}`} style={{ width: canvasWidth }}>
            <div
              className={`absolute inset-y-0 left-0 flex flex-col bg-background ${covered ? "z-10" : "right-0 border-l border-border"}`}
              style={covered ? { right: besidePanel } : undefined}
            >
              {!covered && <BoardEdge width={canvasWidth} space={space} onWidth={setWantedBoard} t={t} />}
              <CanvasPane
                ref={boardRef}
                state={canvas}
                store={backend}
                bookId={book.id}
                pullPage={<PullPage onPull={pullPage} t={t} />}
                highlights={annotations.highlights}
                notes={annotations.notes}
                format={book.format}
                onGoTo={goFromBoard}
                onOpenLink={(url) => void backend.openExternalLink(url).catch(failed)}
                t={t}
              >
                <Tool
                  name={covered ? t.canvasSide : t.canvasFull}
                  Icon={covered ? PanelLeftIcon : MaximizeIcon}
                  onClick={() => showCanvas(covered ? "side" : "full")}
                />
                <Tool name={t.closeCanvas} Icon={XIcon} onClick={() => showCanvas(null)} />
              </CanvasPane>
            </div>
          </section>
        )}
        {panel === "settings" && (
          <SettingsPanel
            settings={settings}
            format={book.format}
            onSettings={changeSettings}
            comfort={comfort}
            onComfort={changeComfort}
            onClose={toggleSettings}
            t={t}
          />
        )}
        {panel === "search" && (
          <SearchPanel
            key={asked.turn}
            initialQuery={asked.query}
            backend={backend}
            book={book}
            onShow={showHit}
            onClose={() => showPanel(null)}
            t={t}
          />
        )}
        {panel === "toc" && (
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
                onGoTo={goToPassage}
                onExport={() => backend.exportNotesMarkdown(book.id)}
                onAddCard={
                  canvasView && canvas.canvas
                    ? (source, at) => board.current?.addCard(source, at)
                    : undefined
                }
                t={t}
              />
            }
            notebook={<NotebookPanel notebook={notebook} onAllNotes={() => setSideTab("notes")} t={t} />}
            toc={toc}
            currentHref={location?.tocHref ?? null}
            progress={location?.progress ?? Number.NaN}
            bookSeconds={bookSeconds}
            approximatePages={location?.page?.approximate ?? false}
            onGoTo={(href) => {
              uncover();
              controls.current?.goTo(href);
            }}
            bookmarks={bookmarks}
            onBookmark={goToPassage}
            onRemoveBookmark={(id) => void remove(id)}
            width={panelWidth}
            windowWidth={beside ? windowWidth - MIN_BOARD : windowWidth}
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
      {speedReading.screen}
      <WarmLight warm={comfort.warm} />
      {annotationMenu.menu}
      {footnote && <FootnotePopover note={footnote} onClose={closeFootnote} t={t} />}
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
