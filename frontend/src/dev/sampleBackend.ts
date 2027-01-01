// Development only: main.tsx loads this file behind `import.meta.env.DEV`, so no
// production build has it. Open http://127.0.0.1:1420/?books=1000 in a browser.
import type {
  AppSnapshot,
  PreferencesSection,
  Backend,
  BookFormat,
  BookStatus,
  BookSummary,
  Bookmark,
  PdfPageView,
  ReadingDay,
  ReadingPosition,
  ReadingSettings,
  ReadingStats,
  SearchHit,
} from "../contracts";
import { NO_COMFORT } from "../reader/comfort/defaults";
import { sampleAnnotations } from "./sampleAnnotations";
import { sampleOcr } from "./sampleOcr";
import { sampleMemory } from "./sampleMemory";
import { sampleDictionary } from "./sampleDictionary";
import { sampleTranslation } from "./sampleTranslation";
import { sampleNotebook } from "./sampleNotebook";
import { sampleCanvas } from "./sampleCanvas";
import { sampleChats } from "./sampleChats";
import { sampleColorNames } from "./sampleColorNames";
import { sampleVocabulary } from "./sampleVocabulary";
import { sampleCitation } from "./sampleCitation";
import { sampleCollections } from "./sampleCollections";
import { sampleImports } from "./sampleImports";
import { sampleTerminal } from "./sampleTerminal";
import { primaryLanguage } from "../reader/speech/voices";

const THINGS = [
  "O Farol", "A Última Chuva", "Cartas", "O Relógio", "The Glass Orchard", "A Quiet Engine", "O Jardim", "Notes",
  "The Salt Road", "Memórias", "A Sombra", "Winter Maps", "O Inventário", "Small Lanterns", "A Ponte", "The Borrowed Sea",
];
const PLACES = [
  "de Areia Branca", "do Sétimo Andar", "from Nowhere", "da Ilha Invisível", "at Low Tide", "dos Dias Iguais",
  "of Harrow Lane", "que Ninguém Leu", "for Beginners", "do Norte",
  "e Outras Histórias Curtas Para Ler Antes de Dormir em Noites Muito Compridas",
];
const AUTHORS = [
  "Áurea Monteverde", "Caio Brandt", "Nell Ashgrove", "Ítalo Sampaio", "Rhea Lindqvist", "Oto Vasconcelos", "Mina Farrow", null,
];
const LANGUAGES = ["pt-BR", "en", "es", "ja", null];
const FORMATS: BookFormat[] = ["epub", "pdf", "epub", "txt"];
const STATUSES: BookStatus[] = ["unread", "reading", "unread", "finished"];
const DAY = 86_400_000;
const TODAY = Date.UTC(2026, 11, 10);

const at = <T>(list: T[], index: number): T => list[index % list.length] as T;

function sampleBook(index: number): BookSummary {
  const status = at(STATUSES, index + Math.floor(index / 5));
  const volume = Math.floor(index / (THINGS.length * PLACES.length));
  const format = at(FORMATS, index + Math.floor(index / 4));
  return {
    id: `sample-${index}`,
    title: `${at(THINGS, index)} ${at(PLACES, index * 3 + 1)}${volume ? ` ${volume + 1}` : ""}`,
    author: at(AUTHORS, index * 5 + Math.floor(index / 8)),
    language: at(LANGUAGES, index * 3 + Math.floor(index / 5)),
    format,
    status,
    progress: status === "finished" ? 1 : status === "reading" ? (((index * 37) % 98) + 1) / 100 : 0,
    lastOpenedAt: status === "unread" ? null : TODAY - ((index * 13) % 400) * DAY,
    importedAt: TODAY - index * DAY,
    pageCount: format === "pdf" ? 40 + ((index * 53) % 900) : null,
  };
}

/** The same as Rust's. */
export const DEFAULT_READING_SETTINGS: ReadingSettings = {
  font: "serif",
  fontSize: 18,
  lineSpacing: 160,
  columnWidth: 680,
  pageTheme: "light",
  customColor: "#dbe7f0",
  columns: "one",
  sidePanelWidth: 360,
  fontWeight: 400,
  pageMargin: 48,
  textFlow: "pages",
  clickToTurn: true,
  pdfFit: "page",
  pdfPages: "auto",
  pdfFlow: "scroll",
  pdfTheme: "light",
  pdfKeepImages: true,
  pdfZoom: 100,
  speedReadingWpm: 250,
  barsAlwaysVisible: false,
  lineMode: "off",
  lineGradient: "blue",
  lineTrio: ["#1d4ed8", "#9a3412", "#15803d"],
};

/** A year of reading with some days off. The streaks here are only for show. */
function sampleStats(): ReadingStats {
  const today = TODAY / DAY;
  const days: ReadingDay[] = [];
  for (let day = today - 364; day <= today; day++) {
    const minutes = (day * 37) % 95;
    if (day % 6 !== 0 && minutes > 20) days.push({ day, seconds: (minutes - 20) * 60, pages: minutes / 4 });
  }
  return {
    today,
    currentStreak: 4,
    longestStreak: 12,
    weekPages: 63.4,
    days,
    books: [{ bookId: "sample-1", secondsLeft: 3 * 3600 + 1500 }],
  };
}

/** What Rust brings back to the default in each section, for a browser without it. */
function restored(section: PreferencesSection, state: AppSnapshot): Partial<AppSnapshot> {
  if (section === "general") return { uiLanguage: "pt-BR", checkUpdates: true, dailyGoalMinutes: null };
  if (section === "appearance") return { uiTheme: "readyomu", uiScale: 100 };
  if (section === "voice") return { speech: { rate: 100, voices: {} } };
  if (section === "translation") return { translation: { ...state.translation, translator: "offline" }, dictionariesOff: [] };
  if (section === "ai") return { terminalFontSize: 13 };
  const { sidePanelWidth, speedReadingWpm } = state.readingSettings;
  return { readingSettings: { ...DEFAULT_READING_SETTINGS, sidePanelWidth, speedReadingWpm }, comfort: NO_COMFORT };
}

/** Everything in memory, so it works in a plain browser, without Rust. */
export function sampleBackend(count: number): Backend {
  let state: AppSnapshot = {
    revision: 0,
    uiLanguage: "pt-BR",
    uiTheme: "readyomu",
    readingSettings: DEFAULT_READING_SETTINGS,
    dailyGoalMinutes: null,
    terminalNoticeSeen: false,
    speech: { rate: 100, voices: {} },
    comfort: NO_COMFORT,
    markerColor: "yellow",
    checkUpdates: true,
    uiScale: 100,
    terminalFontSize: 13,
    translation: { translator: "offline", onlineNoticeSeen: false, hover: true },
    dictionariesOff: [],
    ai: { last: null, paths: { claude: null, codex: null, opencode: null } },
  };
  const change = (next: Partial<AppSnapshot>) => {
    // As in Rust: the same values are not a change.
    const same = Object.entries(next).every(([key, value]) => JSON.stringify(state[key as keyof AppSnapshot]) === JSON.stringify(value));
    if (same) return state;
    state = { ...state, ...next, revision: state.revision + 1 };
    return state;
  };
  let books = Array.from({ length: count }, (_, index) => sampleBook(index));
  const add = (title: string) => {
    const id = `imported-${title}`;
    const unread = { status: "unread", progress: 0, lastOpenedAt: null, importedAt: Date.now() } as const;
    books = [...books, { ...sampleBook(0), ...unread, id, title }];
    return id;
  };
  const positions = new Map<string, ReadingPosition>();
  const bookmarks = new Map<string, Bookmark[]>();
  const pdfViews = new Map<string, PdfPageView>();
  const sidePlaces = new Map<string, ReadingPosition>();
  const chosenLanguages = new Map<string, string>();
  return {
    getState: async () => state,
    setUiLanguage: async (uiLanguage) => change({ uiLanguage }),
    setUiTheme: async (uiTheme) => change({ uiTheme }),
    setReadingSettings: async (readingSettings) => change({ readingSettings }),
    setSpeechSettings: async (speech) => change({ speech }),
    getBookLanguage: async (id) => {
      const book = books.find((candidate) => candidate.id === id);
      if (!book) throw { code: "not_found" };
      return chosenLanguages.get(id) ?? primaryLanguage(book.language);
    },
    setBookLanguage: async (id, language) => {
      const book = books.find((candidate) => candidate.id === id);
      if (!book) throw { code: "not_found" };
      if (language) chosenLanguages.set(id, language);
      else chosenLanguages.delete(id);
      return language ?? primaryLanguage(book.language);
    },
    getVoiceGenders: async () => ({}),
    setComfortSettings: async (comfort) => change({ comfort }),
    setMarkerColor: async (markerColor) => change({ markerColor }),
    setUiScale: async (uiScale) => change({ uiScale }),
    setTerminalFontSize: async (terminalFontSize) => change({ terminalFontSize }),
    restorePreferences: async (section) => change(restored(section, state)),
    openDataDir: async () => {},
    listBooks: async () => books,
    openBook: async (id) => {
      const book = books.find((candidate) => candidate.id === id);
      if (!book) throw { code: "not_found" };
      const status = book.status === "unread" ? "reading" : book.status;
      const opened: BookSummary = { ...book, status, lastOpenedAt: Date.now() };
      books = books.map((candidate) => (candidate.id === id ? opened : candidate));
      return opened;
    },
    removeBook: async (id) => {
      books = books.filter((book) => book.id !== id);
    },
    ...sampleCollections(() => books),
    ...sampleImports(() => books, add),
    ...sampleCitation((id) => books.find((book) => book.id === id)),
    listBookFiles: () => Promise.reject({ code: "reader_unavailable" }),
    readBookFile: () => Promise.reject({ code: "reader_unavailable" }),
    readBookRange: () => Promise.reject({ code: "reader_unavailable" }),
    readBookCover: () => Promise.reject({ code: "book_cover_missing" }),
    readBookOpening: async () => [],
    getReadingPosition: async (bookId) => positions.get(bookId) ?? null,
    saveReadingPosition: async (bookId, { visibleEnd: _end, arrivedBy: _how, ...position }) => {
      positions.set(bookId, position);
    },
    markReadUntilHere: async () => {},
    updatesEnabled: async () => false,
    setReaderSelection: async () => {},
    subscribePassages: async () => () => {},
    placePassage: async () => {},
    checkUpdate: async () => null,
    installUpdate: () => Promise.reject({ code: "update_unavailable" }),
    subscribeUpdateProgress: async () => () => {},
    closeBook: async () => {},
    takeBookLink: async () => null,
    subscribeBookLinks: async () => () => {},
    ...sampleTerminal(),
    setCheckUpdates: async (checkUpdates) => change({ checkUpdates }),
    dismissTerminalNotice: async () => change({ terminalNoticeSeen: true }),
    aiAgentsStatus: async () => [
      { agent: "claude", state: "ready", path: "C:\\Users\\you\\.local\\bin\\claude.exe" },
      { agent: "codex", state: "needsLogin", path: "C:\\Users\\you\\bin\\codex.exe" },
      { agent: "opencode", state: state.ai.paths.opencode ? "installed" : "notInstalled", path: state.ai.paths.opencode },
    ],
    ...sampleChats((agent) => change({ ai: { ...state.ai, last: agent } })),
    setAiAgentPath: async (agent, path) => change({ ai: { ...state.ai, paths: { ...state.ai.paths, [agent]: path } } }),
    listBookmarks: async (bookId) => bookmarks.get(bookId) ?? [],
    addBookmark: async (bookId, bookmark) => {
      const added = { ...bookmark, id: crypto.randomUUID(), createdAt: Date.now() };
      bookmarks.set(bookId, [...(bookmarks.get(bookId) ?? []), added]);
      return added;
    },
    deleteBookmark: async (bookId, bookmarkId) => {
      bookmarks.set(bookId, (bookmarks.get(bookId) ?? []).filter(({ id }) => id !== bookmarkId));
    },
    ...sampleAnnotations(),
    ...sampleColorNames(),
    ...sampleVocabulary((id) => books.find((book) => book.id === id)),
    ...sampleNotebook(),
    getPdfView: async (bookId) => pdfViews.get(bookId) ?? { cropMargins: false, splitPages: false, turn: 0, pageTurns: [], content: null },
    setPdfView: async (bookId, view) => void pdfViews.set(bookId, view),
    getSidePlace: async (bookId) => sidePlaces.get(bookId) ?? null,
    setSidePlace: async (bookId, { visibleEnd: _end, arrivedBy: _how, ...place }) => void sidePlaces.set(bookId, place),
    showSide: async () => {},
    ...sampleMemory(),
    ...sampleTranslation({ saved: () => state.translation, save: (translation) => change({ translation }) }),
    ...sampleOcr(),
    ...sampleDictionary({ off: () => state.dictionariesOff, save: (dictionariesOff) => change({ dictionariesOff }) }),
    ...sampleCanvas(),
    openExternalLink: async (url) => void window.open(url, "_blank", "noopener"),
    setFullScreen: (on) => (on ? document.documentElement.requestFullscreen() : document.exitFullscreen()),
    searchBook: async () => ({ hits: [], nextCursor: null }),
    searchLibrary: async (query) => ({
      books: books.slice(0, 5).map((book) => ({ book, hits: [sampleHit(query)], nextCursor: null })),
      nextCursor: null,
    }),
    recordReading: async () => {},
    getReadingStats: async () => sampleStats(),
    setDailyGoal: async (dailyGoalMinutes) => change({ dailyGoalMinutes }),
    subscribe: async () => () => {},
  };
}

function sampleHit(query: string): SearchHit {
  return { locator: { segment: 0, offset: 0 }, snippet: { before: "… before ", match: query, after: " after …" } };
}
