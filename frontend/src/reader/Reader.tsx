import { CheckIcon, Columns2Icon, GaugeIcon, HighlighterIcon, LanguagesIcon, MaximizeIcon, ShapesIcon, StickyNoteIcon, Volume2Icon } from "lucide-react";
import { type ComponentType, useCallback, useEffect, useRef, useState } from "react";
import type {
  AiSettings,
  Backend,
  BookLinkTarget,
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
import { PullPage } from "../canvas/PullButtons";
import { BookOcr } from "../ocr/OcrNotice";
import { useCanvas } from "../canvas/useCanvas";
import { usePulls } from "../canvas/usePulls";
import { useAnnotationMenu } from "./annotations/useAnnotationMenu";
import { NotesPanel } from "./annotations/NotesPanel";
import { useAnnotations } from "./annotations/useAnnotations";
import { NO_COMFORT } from "./comfort/defaults";
import { ReadingRuler } from "./comfort/ReadingRuler";
import { useComfort } from "./comfort/useComfort";
import { WarmLight } from "./comfort/WarmLight";
import { useReaderBars } from "./bars/useReaderBars";
import { BookmarkCorner } from "./BookmarkCorner";
import { BoardSection } from "./BoardSection";
import { FootnotePopover } from "./FootnotePopover";
import { HighlightCounter } from "./highlightNav/HighlightCounter";
import { ProgressMarks } from "./highlightNav/ProgressMarks";
import { useHighlightNav } from "./highlightNav/useHighlightNav";
import { useLinkedPassage } from "../links/useLinkedPassage";
import { NotebookPanel } from "./notebook/NotebookPanel";
import { useNotebook } from "./notebook/useNotebook";
import { ReaderFooter } from "./ReaderFooter";
import { ReaderNotices } from "./ReaderNotices";
import { SearchPanel } from "./SearchPanel";
import { SettingsPanel } from "./settings/SettingsPanel";
import { type SpeechEngine, systemSpeech } from "./speech/types";
import { useBookLanguage } from "./speech/useBookLanguage";
import { useReaderSpeech } from "./speech/useReaderSpeech";
import { useSpeedReading } from "./speed/useSpeedReading";
import { BookSides, SideToolbars } from "./split/BookSides";
import type { SideId } from "./split/useBookSide";
import { useSplit } from "./split/useSplit";
import { SidePanel } from "./SidePanel";
import { useAiPanelEntry, useAiSelection } from "./aiReading";
import { usePassageRequests } from "./annotations/usePassageRequests";
import { TerminalPanel, useChats } from "./terminal/TerminalPanel";
import type { TranslationSettings } from "../translation/contracts";
import { translatesItself } from "./translate/selected";
import { useTranslationBalloon } from "./translate/useTranslationBalloon";
import type { ReaderTool } from "./ToolsMenu";
import { TopBar } from "./TopBar";
import type {
  BookLocation,
  BookPlace,
  BookSelection,
  BookViewControls,
  BookViewProps,
  StartAt,
  ShownFootnote,
} from "./types";
import { bookmarksOn, useBookmarks } from "./useBookmarks";
import { useChapterTime } from "./useChapterTime";
import { useCtrlWheel, resized } from "./useCtrlWheel";
import { useExternalLinks } from "./useExternalLinks";
import { HistoryButtons, useMouseHistory } from "./usePlaceHistory";
import { useReaderLayout } from "./useReaderLayout";
import { useReaderPanel } from "./useReaderPanel";
import { useReaderSettings } from "./useReaderSettings";
import { useReadUntilHere } from "./useReadUntilHere";
import { useCitation } from "./citation/useCitation";
import { MarkerBadge } from "./marker/MarkerBadge";
import { useMarkerMode } from "./marker/useMarkerMode";
import { typing, useShortcuts } from "./useShortcuts";
import { useFullScreen } from "./useWindow";
import { BOOK_VIEWS } from "./views";
import { useReaderWords } from "./vocabulary/useReaderWords";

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
  /** A highlight or note a link asks to show, in this book. */
  linked?: BookLinkTarget | null;
  onLinked?: () => void;
  /** Who translates and whether the balloon opens by itself, as saved. */
  translation?: TranslationSettings;
  /** Goes to where the package of the offline translator is downloaded. */
  onPackage?: () => void;
  /** The second side of the split screen is in use, or no longer: that is not reading. */
  onLookUp?: (isLookingUp: boolean) => void;
}

const NO_SPEECH: SpeechSettings = { rate: 100, voices: {} };
const NO_TRANSLATION: TranslationSettings = { translator: "offline", onlineNoticeSeen: false, hover: false };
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
  linked = null,
  onLinked = () => {},
  onLookUp,
  translation = NO_TRANSLATION,
  onPackage,
}: ReaderProps) {
  const controls = useRef<BookViewControls | null>(null);
  const panel = useReaderPanel(controls);
  // Here, not in the panel: hiding the panel keeps the shell; closing the book ends it.
  const chats = useChats(backend, book.id);
  const { settings, changeSettings, settingsError } = useReaderSettings(
    backend,
    saved,
  );
  const { comfort, changeComfort, comfortError } = useComfort(backend, savedComfort);
  const layout = useReaderLayout(panel.open, settings.sidePanelWidth);
  const { covered, uncover } = layout;
  // The panel is taken out of the row and starts below the top bar.
  const panelBelowBar = layout.panelOver || layout.barAcross;
  const start = useRef(startPlace);
  const split = useSplit({
    backend,
    book,
    space: layout.space,
    controls,
    onMoved: useCallback((id: SideId) => userMoved.current(id), []),
    onOpened: (id, view) => {
      if (id === "second") {
        if (split.activeNow() === "second" && !typing(document.activeElement)) view.focus();
        return;
      }
      if (start.current) view.goToPlace(start.current);
      start.current = undefined;
      // The second click of a double click that opened the book selects text here.
      document.getSelection()?.removeAllRanges();
    },
    onSwitch: () => {
      annotationMenu.dismiss();
      setFootnote(null);
      tellAi(null);
      speedReading.moved();
    },
    onFailed: () => setErrorRead(null),
  });
  /** Of the side in use; the contents are the same in both. */
  const { location, history } = split.active;
  const isLookingUp = split.active.id === "second";
  useEffect(() => {
    if (!isLookingUp) return;
    onLookUp?.(true);
    return () => onLookUp?.(false);
  }, [isLookingUp, onLookUp]);
  const { error } = split;
  const { toc } = split.first;
  // The last action that failed; the book stays open.
  const [actionError, setActionError] = useState<MessageKey | null>(null);
  // An error stays over the page until it is read; failing again shows it again.
  const [errorRead, setErrorRead] = useState<MessageKey | null>(null);
  const failed = useCallback(
    (reason: unknown) => {
      setActionError(errorKey(reason));
      setErrorRead(null);
    },
    [],
  );
  const { bookmarks, add, remove } = useBookmarks(backend, book.id, failed);
  const notebook = useNotebook(backend, book.id, failed);
  const tellAi = useAiSelection(backend, book.id, book.format);
  const [fullScreen, setFullScreen] = useFullScreen(backend, failed);
  const [goToOpen, setGoToOpen] = useState(false);
  const links = useExternalLinks(backend, () => setActionError(null), failed, t);
  const [footnote, setFootnote] = useState<ShownFootnote | null>(null);
  const closeFootnote = useCallback(() => {
    setFootnote(null);
    controls.current?.focus();
  }, []);
  const { chapterSeconds, bookSeconds } = useChapterTime(backend, book.id, location, split.first.location);
  // A failure is already told by the view.
  usePassageRequests(backend, book.id, split.first.controls);
  useAiPanelEntry(() => void controls.current?.savePosition().catch(() => {}));
  const page = useRef<HTMLElement>(null);
  const View = views[book.format];
  const annotations = useAnnotations(backend, book.id, failed);
  const { board, boardRef, pullPassage, pullPage } = usePulls({
    store: backend,
    book,
    controls,
    location,
    open: layout.board !== null,
    onOpen: () => showCanvas("side"),
    onError: failed,
  });
  const citation = useCitation({ backend, bookId: book.id, format: book.format, onError: failed, onClosed: () => controls.current?.focus(), t });
  /** Set below: the balloon waits for whatever opens over the book. */
  const translate = useRef<(selection: BookSelection) => void>(() => {});
  const bookText = useBookLanguage(backend, book.id, book.language, failed);
  const textLanguage = bookText.language;
  const studied = useReaderWords(backend, book, t, textLanguage);
  const menuBox = useRef<HTMLDivElement>(null);
  const balloonBox = useRef<HTMLDivElement>(null);
  /** Its balloon was closed: the button is the way to have it back. */
  const [dismissed, setDismissed] = useState<BookSelection | null>(null);
  const annotationMenu = useAnnotationMenu({
    annotations,
    controls,
    format: book.format,
    onPull: pullPassage,
    onCite: citation.cite,
    onTranslate: (selection) => translate.current(selection),
    translatesItself: (selection) => selection !== dismissed && translatesItself(selection, { hover: translation.hover, from: textLanguage, to: translation.target ?? language }),
    box: menuBox,
    balloon: balloonBox,
    saveWord: studied.save,
    onExplain: chats
      ? () => {
          tellAi.hold();
          void chats.explain(ai.last, () => panel.openTab("ai"));
        }
      : undefined,
    t,
  });
  const { moveHighlight, loseHighlight } = annotations;
  const canvas = useCanvas(backend, book.id, layout.board !== null, annotations.highlights, annotations.notes);
  // With the board open, its own message is on it.
  const unsaved = canvas.problem?.kind === "save" || canvas.problem?.key === "canvasUndone";
  const canvasError = layout.board === null && unsaved ? canvas.problem?.key : null;
  const lastError = error ?? settingsError ?? comfortError ?? actionError ?? canvasError ?? null;
  const shownError = lastError === errorRead ? null : lastError;
  useEffect(() => setErrorRead((read) => (read === lastError ? read : null)), [lastError]);
  const [lost, setLost] = useState(false);
  /** Being saved: both sides may find the same thing. */
  const finding = useRef(new Set<string>());
  const findOnce = useCallback((id: string, save: () => Promise<unknown>) => {
    if (finding.current.has(id)) return;
    finding.current.add(id);
    void save().finally(() => finding.current.delete(id));
  }, []);
  const onHighlightMoved = useCallback(
    (id: string, place: HighlightPlace) => findOnce(id, () => moveHighlight(id, place)),
    [moveHighlight, findOnce],
  );
  const onHighlightLost = useCallback(
    (id: string) => {
      setLost(true);
      findOnce(id, () => loseHighlight(id));
    },
    [loseHighlight, findOnce],
  );
  const addNote = () => {
    setActionError(null);
    annotationMenu.writeHere(page.current);
  };

  /** The side being read aloud: moving in the other one does not stop the voice. */
  const voiceSide = useRef<SideId>("first");
  const readAloud = useReaderSpeech({
    backend,
    engine,
    saved: speech,
    book: bookText,
    bookLanguage: book.language,
    language,
    source: () => {
      voiceSide.current = split.activeNow();
      return controls.current?.speech;
    },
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
  const balloon = useTranslationBalloon({
    selected: annotationMenu.selected,
    menu: menuBox,
    box: balloonBox,
    onDismissed: setDismissed,
    backend,
    saved: translation,
    from: textLanguage,
    to: translation.target ?? language,
    blocked: speedReading.open || covered || (annotationMenu.menu !== null && !annotationMenu.selected) || footnote !== null || citation.open || links.asking || !!studied.card,
    onError: failed,
    onPackage,
    onOpenLink: (url) => void backend.openExternalLink(url).catch(failed),
    saveWord: studied.save,
    languages: { menu: language, onSource: bookText.choose, onTarget: (target) => void backend.setTranslationTarget(target).catch(failed) },
    speaker: readAloud.speak,
    t,
  });
  translate.current = balloon.translate;
  const marker = useMarkerMode({ annotations, controls, writing: annotationMenu.writing, dismiss: annotationMenu.dismiss, blocked: speedReading.open || covered || annotationMenu.menu !== null });
  /** The user went to another place: the voice, speed reading and the jumps start from there. */
  const moved = (side = split.activeNow()) => {
    if (side === voiceSide.current) readAloud.moved();
    speedReading.moved();
    // Whoever moved on does not want to be taken back by a link still loading.
    if (side === "first") passage.giveUp();
    nav.forget();
    bars.turned();
  };
  const userMoved = useRef(moved);
  userMoved.current = moved;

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

  const [ocrAsks, setOcrAsks] = useState(false);
  /** The bars have their own space; without them, only the book is on the screen. */
  const fixedBars = settings.barsAlwaysVisible || panel.open !== null || layout.board !== null || split.open;
  const bars = useReaderBars({
    fixed: fixedBars,
    notice: !opened || shownError !== null || lost || ocrAsks || speedReading.open,
    voice: readAloud.waits,
    aside: split.picking,
    focusBook: () => controls.current?.focus(),
  });
  // A click on the book closes them, and is not one for the bars.
  const overBook = annotationMenu.menu !== null || footnote !== null;
  useEffect(() => {
    if (overBook) return () => bars.send({ type: "dismissed" });
  }, [overBook, bars]);
  const onScrollBar = useCallback((height: number) => bars.area.current?.style.setProperty("--scroll-bar", `${height}px`), [bars]);

  const closeSplit = () => {
    // The voice cannot go on in a side that is gone.
    if (voiceSide.current === "second") readAloud.moved();
    speedReading.moved();
    split.close();
  };
  /** One of them at a time beside the book. */
  const openSplit = () => {
    layout.setBoard(null);
    split.show();
  };
  const showCanvas = (next: typeof layout.board) => {
    if (next !== null) closeSplit();
    layout.setBoard(next);
    if (next !== null && layout.board === null && layout.isTight) panel.show(null);
  };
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
  const passage = useLinkedPassage({
    linked,
    opened,
    highlights: annotations.highlights,
    notes: annotations.notes,
    listed: annotations.listed,
    // A link is about the reading, not about what is being looked up.
    onHighlight: (highlight) => {
      split.activate("first");
      nav.goToHighlight(highlight);
    },
    onPlace: (place) => {
      split.activate("first");
      goToPassage(place);
    },
    onDone: onLinked,
  });
  const showHit = (hit: SearchHit, occurrence: number) => {
    uncover();
    controls.current?.show(hit, occurrence);
  };

  const marksOn = (at: BookLocation | null) => (at ? bookmarksOn(bookmarks, at.visible) : []);
  const marked = marksOn(location);
  const toggleBookmark = () => {
    setActionError(null);
    const place = controls.current?.place();
    if (marked.length > 0) marked.forEach(({ id }) => void remove(id));
    else if (place) void add(place, location?.chapter ?? null);
  };
  const markReadUntilHere = async () => {
    setActionError(null);
    try {
      // Only the first side is the reading.
      await split.first.controls.current?.savePosition();
      await backend.markReadUntilHere(book.id);
      return true;
    } catch (reason) {
      failed(reason);
      return false;
    }
  };
  const readUntilHere = useReadUntilHere(split.first.location?.progress ?? null, markReadUntilHere);

  useCtrlWheel((direction) => {
    // A PDF zooms from the size on screen, which only its view knows.
    if (book.format === "pdf") return controls.current?.zoom?.(direction);
    const next = resized(settings, direction);
    if (next.fontSize !== settings.fontSize) changeSettings(next);
  });

  useScreenCommands({
    kind: "reader",
    toc: toc ?? [],
    goTo: (href) => {
      uncover();
      controls.current?.goTo(href);
      controls.current?.focus();
    },
    search: panel.search,
    openTab: panel.openTab,
  });

  const uncovered = (action: () => void) => () => {
    if (!speedReading.open) action();
  };
  const startSpeedReading = () => {
    uncover();
    readAloud.close();
    speedReading.start();
  };
  const noteHere = () => {
    uncover();
    addNote();
  };
  /** With the board over the book, its keys wait. */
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

  useShortcuts({
    // Speed reading has a use of its own for this key.
    left: speedReading.open ? () => false : inBook(() => controls.current?.goLeft()),
    right: inBook(() => controls.current?.goRight()),
    back: inBook(goBack),
    forward: inBook(goForward),
    search: uncovered(() => panel.show("search")),
    goTo: inBook(() => setGoToOpen(location !== null && !links.asking)),
    bookmark: inBook(toggleBookmark),
    note: inBook(addNote),
    marker: inBook(marker.toggle),
    translate: inBook(balloon.toggle),
    nextHighlight: inBook(annotationMenu.showNext),
    prevBookHighlight: inBook(() => nav.jump(-1)),
    nextBookHighlight: inBook(() => nav.jump(1)),
    switchSide: () => {
      // An open menu or dialog keeps the keyboard.
      if (!split.open || speedReading.open || document.querySelector("[role=menu], dialog[open]")) return false;
      split.toggle();
      return true;
    },
    fullScreen: () => setFullScreen(!fullScreen),
    escape: () => {
      // The browser closes the dialog itself.
      if (links.asking || speedReading.open || citation.open) return false;
      if (panel.open === "settings") panel.toggleSettings();
      else if (panel.open === "search") panel.show(null);
      else if (marker.on && !covered) marker.stop();
      else if (readAloud.open) readAloud.close();
      else if (startMarked) {
        controls.current?.clearMark();
        setStartMarked(false);
      } else if (covered) layout.setBoard("side");
      else if (fullScreen) setFullScreen(false);
      else {
        bars.send({ type: "asked" });
        return false;
      }
      return true;
    },
  });

  /** Under "⋯", in this order. */
  const tools: ReaderTool[] = [
    {
      name: t.readAloud,
      Icon: Volume2Icon,
      on: readAloud.open,
      // It still opens, to say how to get a voice.
      note: readAloud.missing,
      onChoose: () => {
        // Both mark the sentence on the page.
        speedReading.moved();
        readAloud.toggle();
      },
    },
    ...(book.format === "pdf" ? [] : [{ name: t.speedReading, Icon: GaugeIcon, onChoose: startSpeedReading }]),
    { name: t.noteHere, Icon: StickyNoteIcon, keys: "Ctrl+M", onChoose: noteHere },
    { name: t.toolMarker, Icon: HighlighterIcon, keys: "M", on: marker.on, onChoose: marker.toggle },
    { name: t.translateHover, Icon: LanguagesIcon, keys: "T", on: translation.hover, onChoose: balloon.toggle },
    { name: t.splitScreen, Icon: Columns2Icon, on: split.open, onChoose: split.open ? closeSplit : openSplit },
    { name: t.bookCanvas, Icon: ShapesIcon, on: layout.board !== null, onChoose: () => showCanvas(layout.board === null ? "side" : null) },
    { name: readUntilHere.isMarked ? t.readUntilHereDone : t.readUntilHere, Icon: CheckIcon, disabled: !split.first.location || readUntilHere.isMarked, keepOpen: true, onChoose: () => void readUntilHere.mark() },
    { name: t.fullScreen, Icon: MaximizeIcon, keys: "F11", on: fullScreen, onChoose: () => setFullScreen(!fullScreen) },
  ];

  return (
    <div className="relative h-screen overflow-hidden bg-background text-foreground">
      <div className="relative flex h-full" inert={speedReading.open}>
        <div ref={bars.area} data-bars={fixedBars ? "fixed" : "floating"} data-format={book.format} className="relative flex min-w-0 flex-1 flex-col overflow-clip">
          <div data-bar="top" className="shrink-0">
            <TopBar
              title={book.title}
              chapter={location?.chapter ?? null}
              searchOpen={panel.open === "search"}
              onToggleSearch={() => panel.show(panel.open === "search" ? null : "search")}
              settingsOpen={panel.open === "settings"}
              onToggleSettings={panel.toggleSettings}
              aiOpen={panel.open === "toc" && panel.tab === "ai"}
              onToggleAi={() => (panel.open === "toc" && panel.tab === "ai" ? panel.show(null) : panel.openTab("ai"))}
              panelOpen={panel.open === "toc"}
              onTogglePanel={() => {
                panel.show(panel.open === "toc" ? null : "toc");
                // There it is to take highlights and notes to the board.
                if (layout.panelOver && panel.open !== "toc") panel.setTab("notes");
              }}
              tools={tools}
              onClose={onClose}
              history={<HistoryButtons history={history} onBack={goBack} onForward={goForward} t={t} />}
              t={t}
            />
          </div>
          <div className="relative flex min-h-0 flex-1" style={{ paddingRight: layout.barAcross ? layout.besidePanel : undefined }}>
            <main
              ref={page}
              inert={covered}
              className="relative flex min-w-0 flex-1 flex-col"
              // Scrolling a PDF by hand; Ctrl+wheel only zooms.
              onWheel={(event) => !event.ctrlKey && moved()}
            >
              <div data-bar="tools" className="shrink-0">
                <SideToolbars split={split} />
                {opened && <BookOcr backend={backend} bookId={book.id} language={language} t={t} onRead={bookText.askAgain} onAsking={setOcrAsks} className="border-b border-border px-6 py-2" />}
                <ReaderNotices error={shownError} onErrorRead={opened ? () => setErrorRead(shownError) : null} lost={lost} onLostRead={() => setLost(false)} t={t} />
              </div>
              {!opened && !error && <p className="absolute inset-x-0 top-18 text-center text-sm text-muted-foreground">{t.openingBook}</p>}
              <BookSides split={split} onClose={closeSplit} t={t} draw={(side) => <>
                <ReadingRuler ruler={side === split.active ? comfort.ruler : NO_COMFORT.ruler}>
                  {(onPointer) => (
                    <View
                      backend={side.backend}
                      book={book}
                      t={t}
                      settings={settings}
                      onSettings={changeSettings}
                      onReady={side.onReady}
                      onToc={side.onToc}
                      onLocation={side.onLocation}
                      onError={side.onError}
                      onExternalLink={links.onExternalLink}
                      highlights={annotations.highlights}
                      notes={annotations.notes}
                      vocabulary={{
                        words: studied.words,
                        onWord: (word, rect) => {
                          annotationMenu.dismiss();
                          studied.show(word, rect);
                        },
                      }}
                      onSelection={(selection) => {
                        if (selection) studied.close();
                        if (selection) split.activate(side.id, true);
                        // The selection of the other side ending says nothing of this one's.
                        else if (side.id !== split.activeNow()) return;
                        // Painted by the marker, it opens no menu and is not what the AI reads.
                        const painted = marker.take(selection);
                        if (!painted) annotationMenu.onSelection(selection);
                        tellAi(painted ? null : selection);
                      }}
                      onFootnote={(note) => {
                        split.activate(side.id);
                        setFootnote(note);
                      }}
                      onMoved={() => {
                        studied.close();
                        split.activate(side.id);
                        moved(side.id);
                      }}
                      onLeaving={() => {
                        split.activate(side.id);
                        side.history.leaving();
                      }}
                      onAnnotation={(annotation) => {
                        split.activate(side.id);
                        annotationMenu.onAnnotation(annotation);
                      }}
                      onHighlightMoved={onHighlightMoved}
                      onHighlightLost={onHighlightLost}
                      onPointer={(clientY, clientX = 0) => {
                        onPointer(clientY);
                        bars.pointer(clientX, clientY);
                      }}
                      onPageClick={(kind) => {
                        studied.close();
                        split.activate(side.id);
                        bars.send({ type: kind === "single" ? "clicked" : "doubleClicked" });
                      }}
                      textWatcher={balloon.watcher}
                      textLanguage={textLanguage}
                      underBars={!fixedBars}
                      toolbar={side.toolbar}
                      onScrollBar={onScrollBar}
                      onPicking={side.onPicking}
                    />
                  )}
                </ReadingRuler>
                {marker.on && side === split.active && <MarkerBadge format={book.format} settings={settings} onExit={marker.stop} focusBook={() => controls.current?.focus()} t={t} />}
                {side.toc && <BookmarkCorner marked={marksOn(side.location).length > 0} onToggle={toggleBookmark} settings={settings} isPdf={book.format === "pdf"} t={t} />}
              </>} />
              {/* The voice bar covers no text either. */}
              {readAloud.open && !fixedBars && <div aria-hidden="true" className="h-12 shrink-0" />}
              <div data-bar="bottom" className="shrink-0">
                {readAloud.bar}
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
                  onWent={() => controls.current?.focus()}
                  marks={<ProgressMarks clusters={nav.clusters} highlights={annotations.highlights} onGo={nav.goToMark} t={t} />}
                  extra={
                    nav.any && <HighlightCounter {...nav.counter} color={nav.color} onColor={nav.setColor} onJump={nav.jump} t={t} />
                  }
                  t={t}
                />
              </div>
            </main>
            {layout.board && (
              <BoardSection
                ref={boardRef}
                full={covered}
                onFull={(full) => showCanvas(full ? "full" : "side")}
                onClose={() => showCanvas(null)}
                width={layout.boardWidth}
                space={layout.space}
                onWidth={layout.setBoardWidth}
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
              />
            )}
          </div>
        </div>
        <div className={panelBelowBar ? "contents [&>#reader-panel]:absolute [&>#reader-panel]:top-14 [&>#reader-panel]:right-0 [&>#reader-panel]:bottom-0 [&>#reader-panel]:z-20" : "contents"}>
          {panel.open === "settings" && (
            <SettingsPanel
              settings={settings}
              format={book.format}
              onSettings={changeSettings}
              comfort={comfort}
              onComfort={changeComfort}
              onClose={panel.toggleSettings}
              t={t}
            />
          )}
          {panel.open === "search" && (
            <SearchPanel
              key={panel.asked.turn}
              initialQuery={panel.asked.query}
              backend={backend}
              book={book}
              onShow={showHit}
              onClose={() => panel.show(null)}
              t={t}
            />
          )}
          {panel.open === "toc" && (
            <SidePanel
              tab={panel.tab}
              onTab={panel.setTab}
              onClose={() => panel.show(null)}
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
                  onUndoAiEdit={annotations.undoAiEdit}
                  onAddCard={
                    layout.board && canvas.canvas
                      ? (source, at) => board.current?.addCard(source, at)
                      : undefined
                  }
                  t={t}
                />
              }
              notebook={<NotebookPanel notebook={notebook} onAllNotes={() => panel.setTab("notes")} t={t} />}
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
              width={layout.panelWidth}
              windowWidth={layout.panelSpace}
              onWidth={layout.setPanelWidth}
              onWidthSaved={(width) => {
                layout.setPanelWidth(width);
                if (width !== settings.sidePanelWidth)
                  changeSettings({ ...settings, sidePanelWidth: width });
              }}
              t={t}
            />
          )}
        </div>
      </div>
      {speedReading.screen}
      <WarmLight warm={comfort.warm} />
      {annotationMenu.menu}
      {balloon.balloon}
      {studied.card}
      {footnote && <FootnotePopover note={footnote} onClose={closeFootnote} t={t} />}
      {links.dialog}
      {citation.dialog}
    </div>
  );
}
