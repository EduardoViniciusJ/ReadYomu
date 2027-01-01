// Mirrors the types the Rust side sends (crates/domain and backend/src/ipc.rs).

import type { ScannedPages } from "./ocr/contracts";
import type { DictionaryStore, TranslationSettings, TranslationStore } from "./translation/contracts";
import type { VocabularyStore } from "./vocabulary/contracts";

export type UiLanguage = "pt-BR" | "en";
export type UiTheme = ShownTheme | "system";
/** The ones with colors in styles.css; `system` is always one of them. */
export type ShownTheme = "readyomu" | "dark" | "light" | "blue";

/** `book` is the one the publisher chose. */
export type ReadingFont = "serif" | "sans" | "book";
/** `custom` is the color in `customColor`. */
export type PageTheme = "light" | "sepia" | "gray" | "dark" | "contrast" | "custom";
/** One screen at a time, or one long column. */
export type Flow = "pages" | "scroll";
/** `page`: the whole page fits the window. `zoom`: the percentage in `pdfZoom`. */
export type PdfFit = "page" | "width" | "zoom";
export type PdfTheme = "light" | "dark";
/** `auto`: two when the window is wide enough. */
export type Columns = "one" | "two" | "auto";

/** `gradient`: each line goes from one color to another, and the next one starts where it ended. `three`: each whole line in one of three colors, in turns. */
export type LineMode = "off" | "gradient" | "three";
export type LineGradient = "blue" | "green" | "purple" | "earth" | "teal";
export type LineTrio = readonly [string, string, string];

/** Rust refuses values out of these limits with `invalid_reading_settings`. What starts with `pdf` is for PDFs; the clicks and the side panel, for every book; the rest, for EPUB and TXT. */
export interface ReadingSettings {
  font: ReadingFont;
  /** CSS pixels, 14 to 32. */
  fontSize: number;
  /** Percent of the font size, 120 to 220. */
  lineSpacing: number;
  /** CSS pixels, 480 to 960. */
  columnWidth: number;
  pageTheme: PageTheme;
  /** `#rrggbb`; kept while another theme is chosen. */
  customColor: string;
  /** Missing in settings saved before it existed: Rust reads them as `one`. */
  columns: Columns;
  /** CSS pixels of the side panel, 280 to 2000. Missing in settings saved before it existed: Rust reads them as 360. */
  sidePanelWidth: number;
  // From here to the zoom, all missing in settings saved before they existed: Rust fills them in.
  /** As CSS counts it, 400 to 700. */
  fontWeight: number;
  /** CSS pixels on each side of the text, 0 to 120. */
  pageMargin: number;
  textFlow: Flow;
  /** A click near the left or right edge turns the page; only when `Flow` is `pages`. */
  clickToTurn: boolean;
  pdfFit: PdfFit;
  /** Pages side by side. */
  pdfPages: Columns;
  pdfFlow: Flow;
  pdfTheme: PdfTheme;
  /** The dark theme leaves the images as they are. */
  pdfKeepImages: boolean;
  /** Percent, 50 to 400; for the fit `zoom`. */
  pdfZoom: number;
  /** Words per minute when reading one word at a time, 100 to 600, without counting the pauses. */
  speedReadingWpm: number;
  // The colors of the lines. Missing in settings saved before they existed: Rust fills them in.
  lineMode: LineMode;
  /** Kept while another mode is chosen. */
  lineGradient: LineGradient;
  /** `#rrggbb`, in the order they take turns; kept while another mode is chosen. */
  lineTrio: LineTrio;
  /** The bars of the reader take their own space instead of coming and going over the book. */
  barsAlwaysVisible: boolean;
}

export interface AppSnapshot {
  revision: number;
  uiLanguage: UiLanguage;
  uiTheme: UiTheme;
  readingSettings: ReadingSettings;
  /** Minutes of reading a day; `null` is off. */
  dailyGoalMinutes: number | null;
  /** The short notice of the terminal was read once. */
  terminalNoticeSeen: boolean;
  /** Ask for a new version when the app opens. */
  checkUpdates: boolean;
  /** The AI programs: paths the user gave and the last one started. */
  ai: AiSettings;
  /** Speed and voices to read aloud. */
  speech: SpeechSettings;
  /** Ruler, warm light and reminder to rest. */
  comfort: ComfortSettings;
  /** The last highlight color used: the next highlight starts with it. */
  markerColor: HighlightColor;
  /** Percent, one of `UI_SCALES`: menus and screens, never the letter of the book. */
  uiScale: number;
  /** Letter of the terminal, in pixels, 10 to 20. */
  terminalFontSize: number;
  /** Who translates. */
  translation: TranslationSettings;
  /** The ids of the dictionaries that do not answer. */
  dictionariesOff: string[];
}

/** A part of the settings screen that can go back to its defaults. */
export type PreferencesSection = "general" | "appearance" | "reading" | "voice" | "translation" | "ai";

export type WarmMode = "off" | "on" | "schedule";

/** All of it is off until the user turns something on. */
export interface ComfortSettings {
  /** A band that follows the pointer, with the rest of the book darker. Height in pixels, 24 to 96. */
  ruler: { enabled: boolean; height: number };
  /** `from` and `to` are minutes since midnight; intensity is a percent, 10 to 60. */
  warm: { mode: WarmMode; from: number; to: number; intensity: number };
  /** Reminds to rest after this many minutes of reading, 5 to 120. */
  rest: { enabled: boolean; minutes: number };
}

export interface SpeechSettings {
  /** Percent of the normal speed, 50 to 300. */
  rate: number;
  /** Language (`en`, `pt`, or `und` when unknown) to the name of the voice; at most 8. */
  voices: Record<string, string>;
}

/** As the system describes a voice; never guessed from its name. */
export type VoiceGender = "male" | "female";

/** The AI programs the app connects: the user's own, with their own login. */
export type AiAgent = "claude" | "codex" | "opencode";

export interface AiSettings {
  last: AiAgent | null;
  /** Paths the user gave, for programs outside the PATH. */
  paths: Record<AiAgent, string | null>;
}

/** `installed`: it cannot tell whether it has a login without reading credentials. */
export type AgentState = "notInstalled" | "needsLogin" | "ready" | "installed";

export interface AgentStatus {
  agent: AiAgent;
  state: AgentState;
  /** Where the program was found. */
  path: string | null;
}

/** `continue` goes back to the conversation of a saved tab. */
export type AiAction = "login" | "start" | "continue";

/** What a new chat may start by asking: the name of a study skill. */
export type AiRequest = "explain_selection";

/** A chat tab kept for the next time. The id is of the tab, not of the conversation. */
export interface SavedAiChat {
  id: string;
  agent: AiAgent;
  /** Tells apart the tabs of the same program: 1, 2… */
  number: number;
}

export interface AgentCommand {
  /** To type in the terminal. */
  line: string;
  /** To start again a chat that is not saved: `line` without what it asked. */
  again?: string;
  /** Null for a login, and for a chat that cannot be continued later. */
  chat: SavedAiChat | null;
  /** The program no longer had the conversation of the tab: a new one starts, saved in it when `chat` is there. */
  fresh: boolean;
}

export type BookFormat = "epub" | "pdf" | "txt";
export type BookStatus = "unread" | "reading" | "finished";

export interface BookSummary {
  id: string;
  title: string;
  author: string | null;
  /** BCP 47 tag, such as `en` or `pt-BR`. */
  language: string | null;
  format: BookFormat;
  status: BookStatus;
  /** From 0 to 1. */
  progress: number;
  /** Milliseconds, UTC. */
  lastOpenedAt: number | null;
  /** Milliseconds, UTC. */
  importedAt: number;
  /** PDF only. */
  pageCount: number | null;
  /** The import kept a picture: the cover of the EPUB or the first page of the PDF. */
  hasCover?: boolean;
}

/** A piece of the first page of a book, as plain text. */
export interface OpeningParagraph {
  heading: boolean;
  text: string;
}

/** A file inside a book: for an EPUB, an entry of the ZIP. */
export interface BookFile {
  path: string;
  /** Bytes, uncompressed. */
  size: number;
}

/**
 * A point in a book (T08). `segment` is the EPUB chapter, the PDF page (from 0) or 0
 * in a TXT; `offset` is a UTF-16 unit of the text Rust extracted or, in a PDF, how
 * far down the page, from 0 to 1000 (always 0 in a search result).
 */
export interface BookLocator {
  segment: number;
  offset: number;
  /** PDF only, from 0 to 1000: how far across a page that is split or turned. */
  x?: number;
}

/** Where the reader stopped. */
export interface ReadingPosition extends BookLocator {
  /** EPUB CFI; for a TXT, the CFI of the book the reader builds from it. Empty for a PDF. */
  cfi: string;
  /** From 0 to 1. */
  progress: number;
}

/** `jump`: table of contents, search, "go to" or a link. `reading`: anything else. */
export type ArrivedBy = "reading" | "jump";

/** What is on screen now. From it, Rust decides how far the user has read (no spoilers). */
export interface ReadingStep extends ReadingPosition {
  visibleEnd: BookLocator;
  arrivedBy: ArrivedBy;
}

/** A place to mark. */
export interface NewBookmark extends BookLocator {
  /** Empty for a PDF. */
  cfi: string;
  /** Start of the text on screen, up to 200 characters. Empty for a PDF. */
  quote: string;
  /** The chapter, up to 200 characters. */
  label: string | null;
}

export interface Bookmark extends NewBookmark {
  id: string;
  createdAt: number;
}

/** A key; the real color depends on the theme. */
export type HighlightColor = "yellow" | "green" | "blue" | "pink" | "orange";

/** What each color means to the user, in every book. Only the ones they named. */
export type ColorNames = Partial<Record<HighlightColor, string>>;

export interface ColorNameStore {
  getColorNames(): Promise<ColorNames>;
  /**
   * Answers with every name; one with only spaces takes it away. Refused with
   * `invalid_color`, `invalid_color_name` or `color_name_too_long` (30 UTF-16 units).
   */
  setColorName(color: HighlightColor, name: string): Promise<ColorNames>;
}

/** In fractions of the page, from its top left corner. */
export interface PageRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Degrees clockwise. */
export type PageTurn = 0 | 90 | 180 | 270;

/** How the pages of one PDF are shown. What is saved about the book stays in the original page. */
export interface PdfPageView {
  cropMargins: boolean;
  /** A sheet wider than tall shows as two pages. */
  splitPages: boolean;
  /** Of every page without a turn of its own. */
  turn: PageTurn;
  /** In the order of the pages, each at most once. */
  pageTurns: { page: number; turn: PageTurn }[];
  /** What the margins leave, in odd and even pages; null until it is measured. */
  content: { odd: PageRect; even: PageRect } | null;
}

/** What a highlight covers of one PDF page. */
export interface PagePart {
  page: number;
  /** UTF-16 units of the page's text, as pdf.js gives it. */
  start: number;
  end: number;
  rects: PageRect[];
}

/** EPUB; TXT, whose `start` and `end` count in the whole file; PDF, one part per page. */
export type HighlightAnchor = { cfi: string } | { cfi: string; start: number; end: number } | { parts: PagePart[] };

/** A word read from a scanned page, in pixels of its picture. */
export interface OcrWord {
  text: string;
  /** A space comes after it, in the same line. */
  space: boolean;
  /** The corner at the top left of someone reading the line. */
  x: number;
  y: number;
  /** Along the line. */
  w: number;
  /** Across it. */
  h: number;
}

/** The text of a scanned page. */
export interface OcrPage {
  width: number;
  height: number;
  /** How much the lines are turned clockwise, in degrees. */
  angle: number;
  lines: OcrWord[][];
}

export interface HighlightPlace extends BookLocator {
  anchor: HighlightAnchor;
  /** The text, up to 20,000 UTF-16 units. */
  quote: string;
  /** The text right before and after, up to 32 units each, to find it again. */
  prefix: string;
  suffix: string;
}

/** The last edit of the AI in a highlight or a note: the one that can be undone. */
export interface AiEdit {
  id: number;
  /** The user changed the same thing after: undoing loses that. */
  changedSince: boolean;
  /** The note that comes back; null if there was none. Not there if the edit left it as it was. */
  oldText?: string | null;
  oldColor?: HighlightColor;
}

export interface Highlight extends HighlightPlace {
  id: string;
  color: HighlightColor;
  note: string | null;
  /** Its text was not found in the book. */
  orphan: boolean;
  /** Who made it. An edit does not change it. */
  source: "user" | "ai";
  /** While there is an edit of the AI to undo. */
  aiEdit?: AiEdit;
  /** The entry of the table of contents it is in, if any. */
  chapter: string | null;
  /** Exact in a PDF; estimated by the size of the text in an EPUB or a TXT. Null while the app does not know. */
  page: number | null;
  /** The page the publisher printed ("49", "xiv"), when the EPUB lists them; then `page` is only an estimate. */
  publisherPage?: string;
  createdAt: number;
  updatedAt: number;
}

/** EPUB and TXT; or PDF, where `y` is how far down the page, from 0 to 1. */
export type NoteAnchor = { cfi: string } | { page: number; y: number; x?: number };

export interface NotePlace extends BookLocator {
  anchor: NoteAnchor;
}

export interface BookNote {
  id: string;
  /** Null, with `offset` and `anchor`, in a note of the whole book. */
  segment: number | null;
  offset: number | null;
  anchor: NoteAnchor | null;
  body: string;
  source: "user" | "ai";
  /** As in a highlight. */
  aiEdit?: AiEdit;
  /** As in a highlight; null in a note of the whole book. */
  chapter: string | null;
  page: number | null;
  /** As in a highlight. */
  publisherPage?: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * Highlights and notes. Refused with `invalid_anchor`, `invalid_quote`, `invalid_color`,
 * `note_empty`, `note_too_long` or `not_found`.
 */
export interface AnnotationStore {
  /** In reading order. */
  listHighlights(bookId: string): Promise<Highlight[]>;
  createHighlight(bookId: string, place: HighlightPlace, color: HighlightColor, note: string | null): Promise<Highlight>;
  setHighlightColor(id: string, color: HighlightColor): Promise<void>;
  /** `null` takes the note away. */
  setHighlightNote(id: string, note: string | null): Promise<void>;
  moveHighlight(id: string, place: HighlightPlace): Promise<Highlight>;
  markHighlightOrphan(id: string): Promise<void>;
  deleteHighlight(id: string): Promise<void>;
  listNotes(bookId: string): Promise<BookNote[]>;
  /** Without a place, the note belongs to the whole book. */
  createNote(bookId: string, place: NotePlace | null, body: string): Promise<BookNote>;
  editNote(id: string, body: string): Promise<void>;
  deleteNote(id: string): Promise<void>;
  /**
   * Undoes the edit of the AI on the screen, and gives the note as it is now. Refused with
   * `ai_edit_outdated`, changing nothing, when it is no longer the last one there; and with
   * `ai_edit_changed` when the user changed the same thing after and did not confirm.
   */
  undoNoteEdit(id: string, editId: number, confirmed: boolean): Promise<BookNote>;
  undoHighlightEdit(id: string, editId: number, confirmed: boolean): Promise<Highlight>;
  /**
   * Asks where to save the highlights and notes of the book, in Markdown, and saves them.
   * False when the user gave up. Refused with `not_found` or `notes_not_saved`.
   */
  exportNotesMarkdown(bookId: string): Promise<boolean>;
  /**
   * Asks for a folder and writes one Markdown file per book there; `null` when the user
   * gave up. Refused with `not_found` or `notes_not_saved`.
   */
  exportNotesFolder(bookIds: string[]): Promise<FolderExport | null>;
  /** Calls `listener` when the AI changed the highlights or notes of a book; resolves to the unsubscribe function. */
  subscribeAnnotations(listener: (bookId: string) => void): Promise<() => void>;
}

/** Where a link of an exported note points: a book and one of its highlights or notes. */
export interface BookLinkTarget {
  bookId: string;
  highlight?: string;
  note?: string;
}

export interface BookLinks {
  /**
   * The link waiting to be followed, once; `null` without one. Refused with
   * `book_link_invalid`, `book_link_book_missing` or `book_link_item_missing`.
   */
  takeBookLink(): Promise<BookLinkTarget | null>;
  /** Calls `listener` when a link arrives; resolves to the unsubscribe function. */
  subscribeBookLinks(listener: () => void): Promise<() => void>;
}

/** What happened to the books exported to a folder. */
export interface FolderExport {
  /** Files that are now up to date. */
  written: number;
  /** Books without highlights or notes, so without a file. */
  empty: number;
  /** Names of the files whose text the user changed: left as they were. */
  edited: string[];
  /** Titles of the books whose file could not be written. */
  failed: string[];
}

/** One free text per book. Refused with `not_found` or `notebook_too_long`. */
export interface NotebookStore {
  /** Empty when nothing was written yet. */
  getNotebook(bookId: string): Promise<string>;
  setNotebook(bookId: string, body: string): Promise<void>;
}

export interface PdfViewStore {
  /** Everything off when the pages were never arranged. */
  getPdfView(bookId: string): Promise<PdfPageView>;
  setPdfView(bookId: string, view: PdfPageView): Promise<void>;
}

/** The second side of the split screen: only for looking things up, it never counts as reading. */
export interface SidePlaceStore {
  /** Null for a book that was never split. */
  getSidePlace(bookId: string): Promise<ReadingPosition | null>;
  /** Only keeps the place. */
  setSidePlace(bookId: string, position: ReadingStep): Promise<void>;
  /** Tells the AI tools what the side in use shows. */
  showSide(bookId: string, start: BookLocator, end: BookLocator): Promise<void>;
}

/** One thing the AI remembers. The text came from the AI: show it only as text. */
export interface MemoryItem {
  id: string;
  text: string;
}

/** About the user. `from`: the title of the book it came from, while it exists. */
export interface UserMemoryItem extends MemoryItem {
  from: string | null;
}

export interface AiMemory {
  /** Of the book asked for; empty without one. */
  book: MemoryItem[];
  /** About the user, accepted: the AI gets them in every book. */
  user: UserMemoryItem[];
  /** About the user, waiting: the AI does not get them until the user accepts. */
  pending: UserMemoryItem[];
  /** The memory about the user is on. */
  userOn: boolean;
  /** The AI saved something for the first time and the user has not been told. */
  noticeDue: boolean;
}

/** Refused with `not_found`; accepting, also with `user_memory_full`. */
export interface MemoryStore {
  getMemory(bookId: string | null): Promise<AiMemory>;
  /** Only ever called from a click. */
  approveUserMemory(id: string): Promise<void>;
  /** An item of a book, about the user, or one that waits. */
  deleteMemory(id: string): Promise<void>;
  setUserMemoryEnabled(enabled: boolean): Promise<void>;
  dismissMemoryNotice(): Promise<void>;
  /** Calls `listener` when the AI saved something; resolves to the unsubscribe function. */
  subscribeMemory(listener: () => void): Promise<() => void>;
}

/** Part of a book file, read in pieces so a large PDF does not load whole. */
export interface ByteRange {
  /** Size of the whole file, in bytes. */
  size: number;
  /** Bytes from `begin` up to `end`, fewer at the end of the file. */
  bytes: Uint8Array;
}

/** One place where the query was found. The snippet is plain text: the screen marks `match`. */
export interface SearchHit {
  locator: BookLocator;
  snippet: { before: string; match: string; after: string };
}

export interface SearchPage {
  hits: SearchHit[];
  /** Opaque; pass it back to get the next page. `null` on the last page. */
  nextCursor: string | null;
}

/** The first hits of one book, in reading order. */
export interface BookHits {
  book: BookSummary;
  hits: SearchHit[];
  /** For `searchBook`, to go on in this book; `null` when these are all. */
  nextCursor: string | null;
}

/** Part of the library. It may have few books, or none, and still have a next page. */
export interface LibraryPage {
  /** By title. */
  books: BookHits[];
  /** Opaque; `null` when every book was searched. */
  nextCursor: string | null;
}

export type ImportStatus = "queued" | "reading" | "imported" | "already_there" | "restored" | "failed";

/** One step of one file being imported. */
export interface ImportProgress {
  /** What `importFiles` returned for the file. */
  ticket: number;
  fileName: string;
  status: ImportStatus;
  bookId: string | null;
  /** Why it failed. */
  code: string | null;
  /** Files still waiting in the queue. */
  pending: number;
}

/** Files dragged over the window. */
export type DropEvent = { type: "over" } | { type: "leave" } | { type: "drop"; paths: string[] };

/** One day with reading. `day` counts from 1970-01-01 in the user's time zone. */
export interface ReadingDay {
  day: number;
  seconds: number;
  /** A book without pages uses pages of 1,500 characters. */
  pages: number;
}

export interface ReadingStats {
  today: number;
  currentStreak: number;
  longestStreak: number;
  /** In the last 7 days. */
  weekPages: number;
  /** Only the days with reading, for the last 53 weeks. */
  days: ReadingDay[];
  /** Only the books with enough reading to tell. */
  books: { bookId: string; secondsLeft: number }[];
}

/** Reading time and habit. */
export interface ReadingTime {
  /** Counts reading that ends now. Rust takes at most 60 seconds per call. */
  recordReading(bookId: string, seconds: number): Promise<void>;
  getReadingStats(): Promise<ReadingStats>;
  /** From 1 to 1440; `null` turns the goal off. Refused with `invalid_daily_goal`. */
  setDailyGoal(minutes: number | null): Promise<AppSnapshot>;
}

export interface Collection {
  id: string;
  name: string;
  /** Only books in the library. */
  bookIds: string[];
}

/** The collections of the user. An unknown one is refused with `collection_not_found`. */
export interface Collections {
  /** By name. */
  listCollections(): Promise<Collection[]>;
  /** Names go from 1 to 100 characters. Refused with `collection_name_taken` or `invalid_value`. */
  createCollection(name: string): Promise<Collection>;
  renameCollection(id: string, name: string): Promise<void>;
  /** The books stay in the library. */
  deleteCollection(id: string): Promise<void>;
  setBookInCollection(id: string, bookId: string, included: boolean): Promise<void>;
}

/** A new version of the app. */
export interface UpdateInfo {
  version: string;
  /** Text of the release, plain text. */
  notes: string | null;
}

/** Signed updates. The window only asks; Rust checks and installs. */
export interface Updates {
  /** `false`: this build has no public key, so it never updates. */
  updatesEnabled(): Promise<boolean>;
  /** `null`: no new version, or updates are off. Only reads the release manifest. */
  checkUpdate(): Promise<UpdateInfo | null>;
  /** Downloads, checks the signature, installs and restarts. Refused with
   * `update_unavailable`, `update_signature_invalid`, `update_insecure` or `update_failed`. */
  installUpdate(): Promise<void>;
  /** Whole percent downloaded, or `null` while the size is unknown. */
  subscribeUpdateProgress(listener: (percent: number | null) => void): Promise<() => void>;
}

/** What a rejected command carries. `code` is stable; never show it raw. */
export interface CommandError {
  code: string;
  details?: unknown;
}

/** Everything the interface can ask of the app. Tests inject a fake one. */
/** Where the shell's output and its end arrive. */
export interface TerminalListener {
  output(bytes: Uint8Array): void;
  /** The shell ended, with its exit code when there is one. */
  exit(code: number | null): void;
}

/** The user's own shell in the reader, in the session folder of the book. */
export interface Terminals {
  /**
   * Returns the id of the terminal. A book has up to six; opening one of another
   * book closes them.
   */
  openTerminal(bookId: string, cols: number, rows: number, listener: TerminalListener): Promise<number>;
  /** Only what the user typed, pasted or chose with a click. */
  writeTerminal(id: number, data: string): Promise<void>;
  resizeTerminal(id: number, cols: number, rows: number): Promise<void>;
  /** Ends the shell and every program running in it. */
  closeTerminal(id: number): Promise<void>;
  dismissTerminalNotice(): Promise<AppSnapshot>;
}

/** The chat tabs of a book. Only the id of each conversation is kept, in Rust. */
export interface AiChats {
  /** The saved tabs, in the order they were opened. */
  listAiChats(bookId: string): Promise<SavedAiChat[]>;
  /** The conversation stays in the program. */
  forgetAiChat(bookId: string, chatId: string): Promise<void>;
  /**
   * The line to type in the terminal: the program's own login, the program with the
   * ReadYomu server in a new tab, or back in the tab `chatId` (only for `continue`).
   * Starting may take a few seconds.
   */
  aiAgentCommand(bookId: string, agent: AiAgent, action: AiAction, chatId?: string, ask?: AiRequest): Promise<AgentCommand>;
}

export interface AiAgents extends AiChats {
  /** Where each program is and whether it has a login; takes up to a few seconds. */
  aiAgentsStatus(): Promise<AgentStatus[]>;
  /** `null` goes back to the PATH. */
  setAiAgentPath(agent: AiAgent, path: string | null): Promise<AppSnapshot>;
}

/** What the user selected, for the AI tools. Rust takes the text of an EPUB or TXT from the book. */
export interface ReaderSelection {
  start: BookLocator;
  end: BookLocator;
  /** What the window saw: only a PDF uses it. Up to 20,000 characters. */
  text: string;
  /** The end of a long text was left out. */
  truncated: boolean;
  /** What a highlight of it would be, for the AI to make one. */
  place: HighlightPlace;
}

/** What the reader tells the app for the AI tools. */
export interface AiReading {
  /** Null when nothing is selected. Refused with `invalid_value` for a place out of the book. */
  setReaderSelection(bookId: string, selection: ReaderSelection | null): Promise<void>;
}

/** The highlights the AI makes of what it quotes: Rust finds the text, the window its place on the page. */
export interface AiPassages {
  /** Calls `listener` when the app needs the place of a passage; resolves to the unsubscribe function. */
  subscribePassages(listener: (passage: PassageRequest) => void): Promise<() => void>;
  /** Answers it; null when the passage was not found. Refused with `passage_not_wanted` when it is too late. */
  placePassage(requestId: string, place: PassagePlace): Promise<void>;
}

/** Null when it was not found. A book with fixed pages does not show highlights. */
export type PassagePlace = HighlightPlace | "fixed_layout" | null;

/** A passage the AI wants to highlight, as Rust found it in the text of the book. */
export interface PassageRequest {
  requestId: string;
  bookId: string;
  /** After this many milliseconds nobody waits for the place. */
  waitMs: number;
  /** One per page of a PDF; only one in the other formats. */
  parts: PassagePart[];
  /** The text right before and after it. */
  prefix: string;
  suffix: string;
}

export interface PassagePart {
  segment: number;
  /** UTF-16 units of the text Rust extracted, also in a PDF. */
  start: number;
  end: number;
  text: string;
}

export type CanvasNodeKind = "highlight" | "note" | "text" | "group" | "page" | "image" | "shape";
export type CanvasShape = "rectangle" | "ellipse" | "diamond";

/** Where a page was pulled from. Only Rust names the chapter and the page: what the screen sends of them is ignored. */
export interface CanvasPagePlace extends NotePlace {
  chapter: string | null;
  page: number | null;
  publisherPage?: string;
}

/** `#rrggbb`. Rust keeps it in small letters and refuses anything else. */
export type HexColor = `#${string}`;
export type CanvasColor = HighlightColor | HexColor;

/** A card, or a group around cards. The place is on the board, not inside the group. */
export interface CanvasNode {
  /** UUID, made by the screen. */
  id: string;
  kind: CanvasNodeKind;
  /** What the card shows: set only in a `highlight`. */
  highlightId: string | null;
  /** Set only in a `note`. */
  noteId: string | null;
  /** The group it is in; a group is in none. */
  groupId: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The text of a `text`, a `shape` or a `page` of an EPUB or a TXT, or the title of a `group`; empty in the others. */
  body: string;
  /** Null: the color of the highlight, or none. */
  color: CanvasColor | null;
  /** Set only in an `image` and in a `page` of a PDF: a photo of it. */
  imageId?: string;
  /** Set in a `page`, and in a `text` that comes from a passage of the book. */
  place?: CanvasPagePlace;
  /** Set only in a `shape`. */
  shape?: CanvasShape;
  /** Missing: the user. Rust never changes it in a card it has. */
  source?: "user" | "ai";
  /** Where the AI last put it. While the card is there and in no group, the AI may arrange it. */
  aiPlace?: { x: number; y: number; w: number; h: number };
}

/** An arrow between two nodes. */
export interface CanvasEdge {
  id: string;
  fromId: string;
  toId: string;
  label: string;
}

export type StrokeTool = "pen" | "marker";

/** A freehand stroke, over the cards. */
export interface CanvasStroke {
  id: string;
  tool: StrokeTool;
  /** Null, only for a pen: the one that reads on the board. */
  color: HexColor | null;
  /** On the board, from 1 to 100. */
  size: number;
  /** x, y, x, y… on the board. Rust keeps one decimal place. */
  points: number[];
  /** From 0 to 1, one for each point; null without a real pen. */
  pressures: number[] | null;
  /** In milliseconds: the order on the board. */
  drawnAt: number;
}

export interface Canvas {
  /** In the order they were created. */
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  /** In the order they were drawn. Missing: none. */
  strokes?: CanvasStroke[];
  /** Missing: the one of the theme. */
  background?: HexColor;
}

/** What to write and what to delete; the rest stays as it is. */
export interface CanvasChanges extends Omit<Canvas, "background"> {
  removedNodes: string[];
  removedEdges: string[];
  /** Of `nodes`, the cards of the AI the user did not move: Rust keeps the place it has. */
  unmovedNodes?: string[];
  /** Missing, as `strokes`: none. */
  removedStrokes?: string[];
  /** Missing: as it is. Null: the one of the theme. */
  background?: HexColor | null;
}

export interface CanvasSummary {
  bookId: string;
  /** Without the groups. */
  cards: number;
  updatedAt: number;
}

/** A picture kept for the board of a book. */
export interface CanvasPicture {
  id: string;
  /** In its own pixels. */
  width: number;
  height: number;
}

/** The board of each book. */
export interface CanvasStore {
  /** The books with something on the board, the last changed first. */
  listCanvases(): Promise<CanvasSummary[]>;
  getCanvas(bookId: string): Promise<Canvas>;
  /** All or nothing. Refused with `canvas_text_too_long`, `invalid_value`, `invalid_color` or `not_found`. */
  saveCanvas(bookId: string, changes: CanvasChanges): Promise<void>;
  /** The AI changed the board of a book. */
  subscribeCanvas(listener: (bookId: string) => void): Promise<() => void>;
  /** Asks the user for a PNG, JPEG or WebP file; null when they gave up. Refused as in `addCanvasImage`. */
  chooseCanvasImage(bookId: string): Promise<CanvasPicture | null>;
  /** Refused with `invalid_image`, `image_too_large` or `canvas_images_full`. */
  addCanvasImage(bookId: string, bytes: Uint8Array): Promise<CanvasPicture>;
  readCanvasImage(bookId: string, imageId: string): Promise<ArrayBuffer>;
  /** Asks where to save a PNG or an SVG; false when the user gave up. */
  exportCanvas(bookId: string, bytes: Uint8Array): Promise<boolean>;
}

export type CitationStyle = "abnt" | "apa";

export interface CitationAuthor {
  family: string;
  given: string;
}

/** What a reference needs of a book; an empty text or null is not known. */
export interface BookCitation {
  authors: CitationAuthor[];
  title: string;
  subtitle: string;
  edition: number | null;
  place: string;
  publisher: string;
  year: number | null;
  /** PDF only: the sheet of the file that is page 1 of the book. */
  firstSheet: number | null;
}

/** Where the passage is, as the book itself names it. */
export type Locator = { kind: "none" } | { kind: "pages"; first: string; last: string | null } | { kind: "chapter"; title: string };

export interface CitationDraft {
  citation: BookCitation;
  saved: boolean;
  locator: Locator;
  /** The pages are sheets of the file: the PDF does not say what is printed on them. */
  sheet: boolean;
}

/** The same text for a rich editor and for a plain one. */
export interface Styled {
  html: string;
  text: string;
}

export interface Citation {
  quotation: Styled;
  reference: Styled;
}

export interface CitationRequest {
  citation: BookCitation;
  style: CitationStyle;
  quote: string;
  locator: Locator;
}

/** The pages a PDF prints on the first and last sheets of a passage. */
export interface PrintedPages {
  first: string;
  last: string;
}

export interface CitationStore {
  getCitation(bookId: string, from: BookLocator, to: BookLocator | null, printed: PrintedPages | null): Promise<CitationDraft>;
  saveCitation(bookId: string, citation: BookCitation): Promise<void>;
  formatCitation(bookId: string, request: CitationRequest): Promise<Citation>;
}

export interface Backend extends CitationStore, ReadingTime, AnnotationStore, ColorNameStore, NotebookStore, PdfViewStore, SidePlaceStore, Collections, Updates, Terminals, AiAgents, AiReading, AiPassages, CanvasStore, MemoryStore, BookLinks, TranslationStore, DictionaryStore, VocabularyStore, ScannedPages {
  getState(): Promise<AppSnapshot>;
  setUiLanguage(language: UiLanguage): Promise<AppSnapshot>;
  setUiTheme(theme: UiTheme): Promise<AppSnapshot>;
  setCheckUpdates(enabled: boolean): Promise<AppSnapshot>;
  setReadingSettings(settings: ReadingSettings): Promise<AppSnapshot>;
  setSpeechSettings(settings: SpeechSettings): Promise<AppSnapshot>;
  /** The primary tag (`en`, `pt`) of a book's language, from its text or its file; null when unknown. */
  getBookLanguage(bookId: string): Promise<string | null>;
  /** Keeps the language the user says the book is in; `null` goes back to the one of its text. Answers the one in use. */
  setBookLanguage(bookId: string, language: string | null): Promise<string | null>;
  /** The voices whose gender the system knows, by name. */
  getVoiceGenders(): Promise<Record<string, VoiceGender>>;
  setComfortSettings(settings: ComfortSettings): Promise<AppSnapshot>;
  setMarkerColor(color: HighlightColor): Promise<AppSnapshot>;
  /** 90, 100, 110, 125 or 150. Refused with `invalid_ui_scale`. */
  setUiScale(scale: number): Promise<AppSnapshot>;
  /** From 10 to 20. Refused with `invalid_terminal_font_size`. */
  setTerminalFontSize(size: number): Promise<AppSnapshot>;
  /** Only Rust knows the defaults. */
  restorePreferences(section: PreferencesSection): Promise<AppSnapshot>;
  /** Shows the app's own data folder in the system's file manager. */
  openDataDir(): Promise<void>;
  listBooks(): Promise<BookSummary[]>;
  /** Marks the book as opened now. */
  openBook(bookId: string): Promise<BookSummary>;
  /** The reader closed the book: the AI tools stop seeing it. */
  closeBook(bookId: string): Promise<void>;
  /** Deletes the library's copy of the book, never the user's own file. */
  removeBook(bookId: string, keepNotes: boolean): Promise<void>;
  /** The system dialog; empty when the user gives up. `filterName` names the book files in it. */
  chooseFiles(filterName: string): Promise<string[]>;
  /** Queues the files and returns one ticket per file. The rest comes through `subscribeImports`. */
  importFiles(paths: string[]): Promise<number[]>;
  subscribeImports(listener: (progress: ImportProgress) => void): Promise<() => void>;
  subscribeDrops(listener: (event: DropEvent) => void): Promise<() => void>;
  /** Files inside the book; empty for a PDF or a TXT, which are a single file. */
  listBookFiles(bookId: string): Promise<BookFile[]>;
  /** One file inside the book, or the whole book when `path` is empty. Never a path on disk. */
  readBookFile(bookId: string, path: string): Promise<ArrayBuffer>;
  /** Bytes `[begin, end)` of a single-file book (the PDF view reads this way). */
  readBookRange(bookId: string, begin: number, end: number): Promise<ByteRange>;
  /** PNG, JPEG, WebP or GIF. */
  readBookCover(bookId: string): Promise<ArrayBuffer>;
  /** How an EPUB or a TXT starts; empty if it has no text. */
  readBookOpening(bookId: string): Promise<OpeningParagraph[]>;
  getReadingPosition(bookId: string): Promise<ReadingPosition | null>;
  saveReadingPosition(bookId: string, position: ReadingStep): Promise<void>;
  /** The user says everything up to the saved position was read (no spoilers). */
  markReadUntilHere(bookId: string): Promise<void>;
  /** In reading order. */
  listBookmarks(bookId: string): Promise<Bookmark[]>;
  addBookmark(bookId: string, bookmark: NewBookmark): Promise<Bookmark>;
  deleteBookmark(bookId: string, bookmarkId: string): Promise<void>;
  /** Opens http(s) in the system browser; ask the user before. Refused with `invalid_link` or `link_not_opened`. */
  openExternalLink(url: string): Promise<void>;
  setFullScreen(on: boolean): Promise<void>;
  /** Refused with `search_query_empty`, `search_query_too_long`, `invalid_cursor` or `not_found`. */
  searchBook(bookId: string, query: string, cursor: string | null): Promise<SearchPage>;
  /** In the text of every book. Refused like `searchBook`, without `not_found`. */
  searchLibrary(query: string, cursor: string | null): Promise<LibraryPage>;
  /** Calls `listener` on every state change; resolves to the unsubscribe function. */
  subscribe(listener: (snapshot: AppSnapshot) => void): Promise<() => void>;
}
