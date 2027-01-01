import { Channel, invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import type { AppSnapshot, Backend, ByteRange, ImportProgress, PassageRequest } from "./contracts";
import { BOOK_EXTENSIONS } from "./library/files";
import { ocrBridge } from "./ocr/bridge";
import { utcOffsetMinutes } from "./stats/days";
import { dictionaryBridge, translationBridge } from "./translation/bridge";
import { vocabularyBridge } from "./vocabulary/bridge";

/** Rust refuses more than this at once. */
const MAX_PIECE = 4 * 1024 * 1024;
/** Rust sends the size of the file before the bytes. */
const SIZE_BYTES = 8;

/** Bytes from Rust. When a `fetch` of Tauri fails, they come as a list of numbers until the app is closed. */
async function readBytes(command: string, args: Record<string, unknown>): Promise<ArrayBuffer> {
  const answer = await invoke<ArrayBuffer | number[]>(command, args);
  return Array.isArray(answer) ? Uint8Array.from(answer).buffer : answer;
}

async function readPiece(bookId: string, begin: number, end: number): Promise<ByteRange> {
  const answer = await readBytes("read_book_range", { bookId, begin, end });
  const size = Number(new DataView(answer).getBigUint64(0, true));
  return { size, bytes: new Uint8Array(answer.slice(SIZE_BYTES)) };
}

/** pdf.js joins neighboring ranges, so one request may need several pieces. */
async function readRange(bookId: string, begin: number, end: number): Promise<ByteRange> {
  const first = await readPiece(bookId, begin, Math.min(end, begin + MAX_PIECE));
  const last = Math.min(end, first.size);
  if (begin + first.bytes.length >= last) return first;
  const bytes = new Uint8Array(last - begin);
  bytes.set(first.bytes);
  for (let at = begin + MAX_PIECE; at < last; at += MAX_PIECE) {
    const piece = await readPiece(bookId, at, Math.min(last, at + MAX_PIECE));
    bytes.set(piece.bytes, at - begin);
  }
  return { size: first.size, bytes };
}

/**
 * Bytes for Rust. When a `fetch` of Tauri fails, it writes every message as JSON until the
 * app is closed, and each byte would be a number written out; then they go as base64.
 */
function rawBytes(bytes: Uint8Array): Uint8Array {
  const toJSON = () => {
    const pieces: string[] = [];
    // A call takes only so many arguments.
    for (let at = 0; at < bytes.length; at += 0x8000) pieces.push(String.fromCharCode(...bytes.subarray(at, at + 0x8000)));
    return btoa(pieces.join(""));
  };
  return Object.assign(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), { toJSON });
}

/** The only place that talks to Rust. */
export const bridge: Backend = {
  ...translationBridge,
  ...vocabularyBridge,
  ...dictionaryBridge,
  ...ocrBridge,
  getState: () => invoke("get_state"),
  setUiLanguage: (language) => invoke("set_ui_language", { language }),
  setUiTheme: (theme) => invoke("set_ui_theme", { theme }),
  setReadingSettings: (settings) => invoke("set_reading_settings", { settings }),
  setSpeechSettings: (settings) => invoke("set_speech_settings", { settings }),
  getBookLanguage: (bookId) => invoke("get_book_language", { bookId }),
  setBookLanguage: (bookId, language) => invoke("set_book_language", { bookId, language }),
  getVoiceGenders: () => invoke("get_voice_genders"),
  setComfortSettings: (settings) => invoke("set_comfort_settings", { settings }),
  setMarkerColor: (color) => invoke("set_marker_color", { color }),
  getCitation: (bookId, from, to, printed) => invoke("get_citation", { bookId, from: { segment: from.segment, offset: from.offset }, to: to && { segment: to.segment, offset: to.offset }, printed }),
  saveCitation: (bookId, citation) => invoke("save_citation", { bookId, citation }),
  formatCitation: (bookId, request) => invoke("format_citation", { bookId, ...request }),
  setUiScale: (scale) => invoke("set_ui_scale", { scale }),
  setTerminalFontSize: (size) => invoke("set_terminal_font_size", { size }),
  restorePreferences: (section) => invoke("restore_preferences", { section }),
  openDataDir: () => invoke("open_data_dir"),
  listBooks: () => invoke("list_books"),
  openBook: (bookId) => invoke("open_book", { bookId }),
  closeBook: (bookId) => invoke("close_book", { bookId }),
  removeBook: (bookId, keepNotes) => invoke("remove_book", { bookId, keepNotes }),
  listCollections: () => invoke("list_collections"),
  createCollection: (name) => invoke("create_collection", { name }),
  renameCollection: (id, name) => invoke("rename_collection", { id, name }),
  deleteCollection: (id) => invoke("delete_collection", { id }),
  setBookInCollection: (id, bookId, included) => invoke("set_book_in_collection", { id, bookId, included }),
  chooseFiles: async (name) => (await open({ multiple: true, filters: [{ name, extensions: BOOK_EXTENSIONS }] })) ?? [],
  importFiles: (paths) => invoke("import_files", { paths }),
  subscribeImports: (listener) =>
    getCurrentWindow().listen<ImportProgress>("import-progress", (event) => listener(event.payload)),
  subscribeDrops: (listener) =>
    getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "drop") listener({ type: "drop", paths: payload.paths });
      else if (payload.type === "leave") listener({ type: "leave" });
      // Without paths, it is something of the page being dragged, not files.
      else if (payload.type === "enter" && payload.paths.length > 0) listener({ type: "over" });
    }),
  listBookFiles: (bookId) => invoke("list_book_files", { bookId }),
  readBookFile: (bookId, path) => readBytes("read_book_file", { bookId, path }),
  readBookRange: readRange,
  readBookCover: (bookId) => readBytes("read_book_cover", { bookId }),
  readBookOpening: (bookId) => invoke("read_book_opening", { bookId }),
  searchBook: (bookId, query, cursor) => invoke("search_book", { bookId, query, cursor }),
  searchLibrary: (query, cursor) => invoke("search_library", { query, cursor }),
  getReadingPosition: (bookId) => invoke("get_reading_position", { bookId }),
  saveReadingPosition: (bookId, position) => invoke("save_reading_position", { bookId, position }),
  markReadUntilHere: (bookId) => invoke("mark_read_until_here", { bookId }),
  setReaderSelection: (bookId, selection) => invoke("set_reader_selection", { bookId, selection }),
  subscribePassages: (listener) => getCurrentWindow().listen<PassageRequest>("passage-wanted", (event) => listener(event.payload)),
  placePassage: (requestId, place) => invoke("place_passage", { requestId, place }),
  listBookmarks: (bookId) => invoke("list_bookmarks", { bookId }),
  addBookmark: (bookId, bookmark) => invoke("add_bookmark", { bookId, bookmark }),
  deleteBookmark: (bookId, bookmarkId) => invoke("delete_bookmark", { bookId, bookmarkId }),
  listHighlights: (bookId) => invoke("list_highlights", { bookId }),
  createHighlight: (bookId, place, color, note) => invoke("create_highlight", { bookId, place, color, note }),
  setHighlightColor: (id, color) => invoke("set_highlight_color", { id, color }),
  setHighlightNote: (id, note) => invoke("set_highlight_note", { id, note }),
  moveHighlight: (id, place) => invoke("move_highlight", { id, place }),
  markHighlightOrphan: (id) => invoke("mark_highlight_orphan", { id }),
  deleteHighlight: (id) => invoke("delete_highlight", { id }),
  getColorNames: () => invoke("get_color_names"),
  setColorName: (color, name) => invoke("set_color_name", { color, name }),
  listNotes: (bookId) => invoke("list_notes", { bookId }),
  createNote: (bookId, place, body) => invoke("create_note", { bookId, place, body }),
  editNote: (id, body) => invoke("edit_note", { id, body }),
  deleteNote: (id) => invoke("delete_note", { id }),
  undoNoteEdit: (id, editId, confirmed) => invoke("undo_note_edit", { id, editId, confirmed }),
  undoHighlightEdit: (id, editId, confirmed) => invoke("undo_highlight_edit", { id, editId, confirmed }),
  exportNotesMarkdown: (bookId) => invoke("export_notes_markdown", { bookId }),
  exportNotesFolder: (bookIds) => invoke("export_notes_folder", { bookIds }),
  subscribeAnnotations: (listener) =>
    getCurrentWindow().listen<{ bookId: string }>("annotations-changed", (event) => listener(event.payload.bookId)),
  getNotebook: (bookId) => invoke("get_notebook", { bookId }),
  setNotebook: (bookId, body) => invoke("set_notebook", { bookId, body }),
  getPdfView: (bookId) => invoke("get_pdf_view", { bookId }),
  setPdfView: (bookId, view) => invoke("set_pdf_view", { bookId, view }),
  getSidePlace: (bookId) => invoke("get_side_place", { bookId }),
  setSidePlace: (bookId, position) => invoke("set_side_place", { bookId, position }),
  showSide: (bookId, start, end) => invoke("show_side", { bookId, start, end }),
  getMemory: (bookId) => invoke("get_memory", { bookId }),
  approveUserMemory: (id) => invoke("approve_user_memory", { id }),
  deleteMemory: (id) => invoke("delete_memory", { id }),
  setUserMemoryEnabled: (enabled) => invoke("set_user_memory_enabled", { enabled }),
  dismissMemoryNotice: () => invoke("dismiss_memory_notice"),
  subscribeMemory: (listener) => getCurrentWindow().listen("memory-changed", () => listener()),
  listCanvases: () => invoke("list_canvases"),
  getCanvas: (bookId) => invoke("get_canvas", { bookId }),
  saveCanvas: (bookId, changes) => invoke("save_canvas", { bookId, changes }),
  subscribeCanvas: (listener) => getCurrentWindow().listen<{ bookId: string }>("canvas-changed", (event) => listener(event.payload.bookId)),
  chooseCanvasImage: (bookId) => invoke("choose_canvas_image", { bookId }),
  addCanvasImage: (bookId, bytes) => invoke("add_canvas_image", rawBytes(bytes), { headers: { "book-id": bookId } }),
  readCanvasImage: (bookId, imageId) => readBytes("read_canvas_image", { bookId, imageId }),
  exportCanvas: (bookId, bytes) => invoke("export_canvas", rawBytes(bytes), { headers: { "book-id": bookId } }),
  openExternalLink: (url) => invoke("open_external_link", { url }),
  takeBookLink: () => invoke("take_book_link"),
  subscribeBookLinks: (listener) => getCurrentWindow().listen("book-link", () => listener()),
  setFullScreen: (on) => getCurrentWindow().setFullscreen(on),
  recordReading: (bookId, seconds) =>
    invoke("record_reading", { bookId, seconds, utcOffsetMinutes: utcOffsetMinutes() }),
  getReadingStats: () => invoke("get_reading_stats", { utcOffsetMinutes: utcOffsetMinutes() }),
  setDailyGoal: (minutes) => invoke("set_daily_goal", { minutes }),
  openTerminal: (bookId, cols, rows, listener) => {
    // Raw bytes: a character cut between two pieces is joined by the terminal.
    const output = new Channel<ArrayBuffer>((bytes) => listener.output(new Uint8Array(bytes)));
    const exit = new Channel<number | null>((code) => listener.exit(code));
    return invoke("terminal_open", { bookId, cols, rows, output, exit });
  },
  writeTerminal: (id, data) => invoke("terminal_write", { id, data }),
  resizeTerminal: (id, cols, rows) => invoke("terminal_resize", { id, cols, rows }),
  closeTerminal: (id) => invoke("terminal_close", { id }),
  setCheckUpdates: (enabled) => invoke("set_check_updates", { enabled }),
  dismissTerminalNotice: () => invoke("dismiss_terminal_notice"),
  aiAgentsStatus: () => invoke("ai_agents_status"),
  aiAgentCommand: (bookId, agent, action, chatId, ask) => invoke("ai_agent_command", { bookId, agent, action, chatId, ask }),
  listAiChats: (bookId) => invoke("list_ai_chats", { bookId }),
  forgetAiChat: (bookId, chatId) => invoke("forget_ai_chat", { bookId, chatId }),
  setAiAgentPath: (agent, path) => invoke("set_ai_agent_path", { agent, path }),
  subscribe: (listener) =>
    getCurrentWindow().listen<AppSnapshot>("app-state-changed", (event) => listener(event.payload)),
  updatesEnabled: () => invoke("updates_enabled"),
  checkUpdate: () => invoke("check_update"),
  installUpdate: () => invoke("install_update"),
  subscribeUpdateProgress: (listener) =>
    getCurrentWindow().listen<number | null>("update-progress", (event) => listener(event.payload)),
};
