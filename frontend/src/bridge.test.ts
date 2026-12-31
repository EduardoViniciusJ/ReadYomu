import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bridge } from "./bridge";

describe("bridge", () => {
  const command = vi.fn();

  beforeEach(() => {
    mockWindows("main");
    mockIPC(command, { shouldMockEvents: true });
  });
  afterEach(clearMocks);

  it("reads the state", async () => {
    command.mockReturnValueOnce({ revision: 0, uiLanguage: "pt-BR", uiTheme: "dark" });
    expect(await bridge.getState()).toEqual({ revision: 0, uiLanguage: "pt-BR", uiTheme: "dark" });
    expect(command).toHaveBeenCalledWith("get_state", {});
  });

  it("asks for, keeps and formats a citation", async () => {
    const at = { segment: 1, offset: 2, anchor: "not sent" };
    await bridge.getCitation("b1", at, null, null);
    expect(command).toHaveBeenLastCalledWith("get_citation", { bookId: "b1", from: { segment: 1, offset: 2 }, to: null, printed: null });
    const citation = { authors: [], title: "T", subtitle: "", edition: null, place: "", publisher: "", year: null, firstSheet: null };
    await bridge.saveCitation("b1", citation);
    expect(command).toHaveBeenLastCalledWith("save_citation", { bookId: "b1", citation });
    const request = { citation, style: "apa" as const, quote: "q", locator: { kind: "none" as const } };
    await bridge.formatCitation("b1", request);
    expect(command).toHaveBeenLastCalledWith("format_citation", { bookId: "b1", ...request });
  });

  it("sends the chosen language", async () => {
    await bridge.setUiLanguage("en");
    expect(command).toHaveBeenCalledWith("set_ui_language", { language: "en" });
  });

  // After a failed `fetch`, Tauri writes every message as JSON until the app is closed.
  it("sends a picture and a board as bytes, or as base64 where only text goes", async () => {
    const bytes = new Uint8Array(100_000).map((_, at) => at % 251);
    await bridge.addCanvasImage("b1", bytes);
    await bridge.exportCanvas("b1", bytes);
    expect(command.mock.calls.map(([name]) => name)).toEqual(["add_canvas_image", "export_canvas"]);
    for (const [, payload] of command.mock.calls) {
      expect(payload).toBeInstanceOf(Uint8Array);
      const asTauri = (_key: string, value: unknown) => (value instanceof Uint8Array ? Array.from(value) : value);
      expect(JSON.parse(JSON.stringify({ payload }, asTauri)).payload).toBe(Buffer.from(bytes).toString("base64"));
    }
  });

  it("sends the chosen theme", async () => {
    await bridge.setUiTheme("light");
    expect(command).toHaveBeenCalledWith("set_ui_theme", { theme: "light" });
  });

  it("sends every reading setting", async () => {
    const settings = { font: "sans", fontSize: 20, lineSpacing: 180, columnWidth: 720, pageTheme: "sepia", customColor: "#203a4c", columns: "two", sidePanelWidth: 480, fontWeight: 500, pageMargin: 72, textFlow: "scroll", clickToTurn: false,
      pdfFit: "width", pdfPages: "two", pdfFlow: "pages", pdfTheme: "dark", pdfKeepImages: false, pdfZoom: 150, speedReadingWpm: 325, lineMode: "three", lineGradient: "earth", lineTrio: ["#aa0000", "#00aa00", "#0000aa"], barsAlwaysVisible: true } as const;
    await bridge.setReadingSettings(settings);
    expect(command).toHaveBeenCalledWith("set_reading_settings", { settings });
    const speech = { rate: 150, voices: { en: "A voice" } };
    await bridge.setSpeechSettings(speech);
    expect(command).toHaveBeenCalledWith("set_speech_settings", { settings: speech });
    await bridge.getBookLanguage("b1");
    expect(command).toHaveBeenLastCalledWith("get_book_language", { bookId: "b1" });
    await bridge.getVoiceGenders();
    expect(command).toHaveBeenLastCalledWith("get_voice_genders", {});
  });

  it("takes the waiting link and hears of a new one", async () => {
    await bridge.takeBookLink();
    expect(command).toHaveBeenLastCalledWith("take_book_link", {});
    const listener = vi.fn();
    await bridge.subscribeBookLinks(listener);
    await emit("book-link");
    expect(listener).toHaveBeenCalledOnce();
  });

  it("lists, opens, closes and removes books", async () => {
    await bridge.listBooks();
    expect(command).toHaveBeenLastCalledWith("list_books", {});
    await bridge.openBook("b1");
    expect(command).toHaveBeenLastCalledWith("open_book", { bookId: "b1" });
    await bridge.closeBook("b1");
    expect(command).toHaveBeenLastCalledWith("close_book", { bookId: "b1" });
    await bridge.removeBook("b1", true);
    expect(command).toHaveBeenLastCalledWith("remove_book", { bookId: "b1", keepNotes: true });
  });

  it("manages collections", async () => {
    await bridge.listCollections();
    expect(command).toHaveBeenLastCalledWith("list_collections", {});
    await bridge.createCollection("Provas");
    expect(command).toHaveBeenLastCalledWith("create_collection", { name: "Provas" });
    await bridge.renameCollection("c1", "Estudo");
    expect(command).toHaveBeenLastCalledWith("rename_collection", { id: "c1", name: "Estudo" });
    await bridge.deleteCollection("c1");
    expect(command).toHaveBeenLastCalledWith("delete_collection", { id: "c1" });
    await bridge.setBookInCollection("c1", "b1", true);
    expect(command).toHaveBeenLastCalledWith("set_book_in_collection", { id: "c1", bookId: "b1", included: true });
  });

  it("chooses book files in the system dialog", async () => {
    command.mockReturnValueOnce(["C:\\a.epub"]);
    expect(await bridge.chooseFiles("Livros")).toEqual(["C:\\a.epub"]);
    const filters = [{ name: "Livros", extensions: ["epub", "pdf", "txt"] }];
    expect(command).toHaveBeenCalledWith("plugin:dialog|open", { options: { multiple: true, filters } });
    command.mockReturnValueOnce(null);
    expect(await bridge.chooseFiles("Livros")).toEqual([]);
  });

  it("imports files and delivers their progress", async () => {
    command.mockReturnValueOnce([7]);
    expect(await bridge.importFiles(["C:\\a.epub"])).toEqual([7]);
    expect(command).toHaveBeenCalledWith("import_files", { paths: ["C:\\a.epub"] });
    const listener = vi.fn();
    await bridge.subscribeImports(listener);
    await emit("import-progress", { ticket: 7, status: "queued" });
    expect(listener).toHaveBeenCalledExactlyOnceWith({ ticket: 7, status: "queued" });
  });

  it("checks and installs updates, and delivers the download progress", async () => {
    command.mockReturnValueOnce({ version: "0.2.0", notes: null });
    expect(await bridge.checkUpdate()).toEqual({ version: "0.2.0", notes: null });
    expect(command).toHaveBeenLastCalledWith("check_update", {});
    await bridge.installUpdate();
    expect(command).toHaveBeenLastCalledWith("install_update", {});
    const listener = vi.fn();
    await bridge.subscribeUpdateProgress(listener);
    await emit("update-progress", 40);
    await emit("update-progress", null);
    expect(listener.mock.calls).toEqual([[40], [null]]);
  });

  it("sends the choice to ask for updates, and asks whether updates are on", async () => {
    await bridge.setCheckUpdates(false);
    expect(command).toHaveBeenLastCalledWith("set_check_updates", { enabled: false });
    command.mockReturnValueOnce(true);
    expect(await bridge.updatesEnabled()).toBe(true);
    expect(command).toHaveBeenLastCalledWith("updates_enabled", {});
  });

  it("tells when files are dragged over the window and dropped", async () => {
    const listener = vi.fn();
    await bridge.subscribeDrops(listener);
    const position = { x: 1, y: 1 };
    await emit("tauri://drag-enter", { paths: [], position });
    expect(listener).not.toHaveBeenCalled();
    await emit("tauri://drag-enter", { paths: ["C:\\a.epub"], position });
    await emit("tauri://drag-over", { position });
    await emit("tauri://drag-drop", { paths: ["C:\\a.epub"], position });
    await emit("tauri://drag-leave", {});
    const events = listener.mock.calls.map(([event]) => event);
    expect(events).toEqual([{ type: "over" }, { type: "drop", paths: ["C:\\a.epub"] }, { type: "leave" }]);
  });

  describe("reading a PDF in pieces", () => {
    const MIB = 1024 * 1024;
    const file = Uint8Array.from({ length: 9 * MIB + 5 }, (_, index) => (index * 31) % 251);
    const pieces = () => command.mock.calls.map(([, { begin, end }]) => [begin, end]);

    beforeEach(() => {
      command.mockReset();
      command.mockImplementation((_, { begin, end }: { begin: number; end: number }) => {
        const bytes = file.subarray(begin, end);
        const answer = new Uint8Array(8 + bytes.length);
        new DataView(answer.buffer).setBigUint64(0, BigInt(file.length), true);
        answer.set(bytes, 8);
        return answer.buffer;
      });
    });

    it("takes the size off the bytes", async () => {
      expect(await bridge.readBookRange("b1", 10, 20)).toEqual({ size: file.length, bytes: file.slice(10, 20) });
      expect(pieces()).toEqual([[10, 20]]);
    });

    // After a failed `fetch`, Tauri brings the bytes as a list of numbers until the app is closed.
    it("reads the pieces also when they come as text", async () => {
      const whole = command.getMockImplementation();
      command.mockImplementation((...call) => Array.from(new Uint8Array(whole?.(...call))));
      expect(await bridge.readBookRange("b1", 10, 20)).toEqual({ size: file.length, bytes: file.slice(10, 20) });
    });

    it("asks again when Rust cannot send everything at once", async () => {
      const { size, bytes } = await bridge.readBookRange("b1", 100, 20 * MIB);
      expect(size).toBe(file.length);
      expect(bytes.length).toBe(file.length - 100);
      expect(bytes.every((byte, index) => byte === file[index + 100])).toBe(true);
      expect(pieces()).toEqual([
        [100, 100 + 4 * MIB],
        [100 + 4 * MIB, 100 + 8 * MIB],
        [100 + 8 * MIB, file.length],
      ]);
    });
  });

  it("gives the files and the pictures of a book as bytes, also when they come as text", async () => {
    const bytes = new Uint8Array([60, 0, 255]);
    for (const answer of [bytes.buffer, Array.from(bytes)]) {
      command.mockReturnValueOnce(answer).mockReturnValueOnce(answer);
      const read = [await bridge.readBookFile("b1", "one.xhtml"), await bridge.readCanvasImage("b1", "photo")];
      for (const one of read) {
        expect(one).toBeInstanceOf(ArrayBuffer);
        expect(new Uint8Array(one)).toEqual(bytes);
      }
    }
  });

  it("reads the files of a book and the reading position", async () => {
    await bridge.listBookFiles("b1");
    expect(command).toHaveBeenLastCalledWith("list_book_files", { bookId: "b1" });
    await bridge.readBookFile("b1", "OEBPS/one.xhtml");
    expect(command).toHaveBeenLastCalledWith("read_book_file", { bookId: "b1", path: "OEBPS/one.xhtml" });
    await bridge.readBookOpening("b1");
    expect(command).toHaveBeenLastCalledWith("read_book_opening", { bookId: "b1" });
    await bridge.getReadingPosition("b1");
    expect(command).toHaveBeenLastCalledWith("get_reading_position", { bookId: "b1" });
    const visibleEnd = { segment: 3, offset: 900 };
    const position = { cfi: "", progress: 0.5, segment: 3, offset: 10, visibleEnd, arrivedBy: "reading" } as const;
    await bridge.saveReadingPosition("b1", position);
    expect(command).toHaveBeenLastCalledWith("save_reading_position", { bookId: "b1", position });
  });

  it("searches a book page by page", async () => {
    const page = { hits: [], nextCursor: null };
    command.mockReturnValueOnce(page);
    expect(await bridge.searchBook("b1", "coração", "3.10")).toEqual(page);
    expect(command).toHaveBeenCalledWith("search_book", { bookId: "b1", query: "coração", cursor: "3.10" });
  });

  it("searches every book page by page", async () => {
    const page = { books: [], nextCursor: null };
    command.mockReturnValueOnce(page);
    expect(await bridge.searchLibrary("coração", "b1")).toEqual(page);
    expect(command).toHaveBeenCalledWith("search_library", { query: "coração", cursor: "b1" });
  });

  it("sends highlights and notes as Rust expects them", async () => {
    const place = { segment: 1, offset: 4, anchor: { cfi: "epubcfi(/6/4)" }, quote: "é 👩‍👧", prefix: "", suffix: "." };
    const point = { segment: 1, offset: 4, anchor: { cfi: "epubcfi(/6/4)" } };
    const calls: [() => Promise<unknown>, string, object][] = [
      [() => bridge.listHighlights("b1"), "list_highlights", { bookId: "b1" }],
      [() => bridge.createHighlight("b1", place, "pink", null), "create_highlight", { bookId: "b1", place, color: "pink", note: null }],
      [() => bridge.setHighlightColor("h1", "blue"), "set_highlight_color", { id: "h1", color: "blue" }],
      [() => bridge.setHighlightNote("h1", "oi"), "set_highlight_note", { id: "h1", note: "oi" }],
      [() => bridge.moveHighlight("h1", place), "move_highlight", { id: "h1", place }],
      [() => bridge.markHighlightOrphan("h1"), "mark_highlight_orphan", { id: "h1" }],
      [() => bridge.deleteHighlight("h1"), "delete_highlight", { id: "h1" }],
      [() => bridge.listNotes("b1"), "list_notes", { bookId: "b1" }],
      [() => bridge.createNote("b1", point, "oi"), "create_note", { bookId: "b1", place: point, body: "oi" }],
      [() => bridge.editNote("n1", "oi"), "edit_note", { id: "n1", body: "oi" }],
      [() => bridge.deleteNote("n1"), "delete_note", { id: "n1" }],
      [() => bridge.undoNoteEdit("n1", 7, false), "undo_note_edit", { id: "n1", editId: 7, confirmed: false }],
      [() => bridge.undoHighlightEdit("h1", 7, true), "undo_highlight_edit", { id: "h1", editId: 7, confirmed: true }],
      [() => bridge.exportNotesMarkdown("b1"), "export_notes_markdown", { bookId: "b1" }],
      [() => bridge.exportNotesFolder(["b1"]), "export_notes_folder", { bookIds: ["b1"] }],
      [() => bridge.getNotebook("b1"), "get_notebook", { bookId: "b1" }],
      [() => bridge.setNotebook("b1", "oi"), "set_notebook", { bookId: "b1", body: "oi" }],
      [() => bridge.getMemory("b1"), "get_memory", { bookId: "b1" }],
      [() => bridge.getMemory(null), "get_memory", { bookId: null }],
      [() => bridge.approveUserMemory("m1"), "approve_user_memory", { id: "m1" }],
      [() => bridge.deleteMemory("m1"), "delete_memory", { id: "m1" }],
      [() => bridge.setUserMemoryEnabled(false), "set_user_memory_enabled", { enabled: false }],
      [() => bridge.dismissMemoryNotice(), "dismiss_memory_notice", {}],
    ];
    for (const [call, name, args] of calls) {
      await call();
      expect(command).toHaveBeenLastCalledWith(name, args);
    }
  });

  it("tells the passage the app wants, and sends its place", async () => {
    const listener = vi.fn();
    await bridge.subscribePassages(listener);
    const passage = { requestId: "r1", bookId: "b1", waitMs: 1000, parts: [], prefix: "", suffix: "" };
    await emit("passage-wanted", passage);
    expect(listener).toHaveBeenCalledExactlyOnceWith(passage);
    await bridge.placePassage("r1", null);
    expect(command).toHaveBeenLastCalledWith("place_passage", { requestId: "r1", place: null });
  });

  it("reads and saves how the pages of a PDF are shown", async () => {
    const view = { cropMargins: true, splitPages: false, turn: 90 as const, pageTurns: [{ page: 2, turn: 0 as const }], content: null };
    command.mockReturnValueOnce(view);
    expect(await bridge.getPdfView("b1")).toEqual(view);
    expect(command).toHaveBeenLastCalledWith("get_pdf_view", { bookId: "b1" });
    await bridge.setPdfView("b1", view);
    expect(command).toHaveBeenLastCalledWith("set_pdf_view", { bookId: "b1", view });
  });

  it("keeps and shows the second side of the split screen", async () => {
    const step = { cfi: "", progress: 0.4, segment: 1, offset: 300, x: 750, visibleEnd: { segment: 1, offset: 900 }, arrivedBy: "jump" as const };
    command.mockReturnValueOnce(null);
    expect(await bridge.getSidePlace("b1")).toBeNull();
    expect(command).toHaveBeenLastCalledWith("get_side_place", { bookId: "b1" });
    await bridge.setSidePlace("b1", step);
    expect(command).toHaveBeenLastCalledWith("set_side_place", { bookId: "b1", position: step });
    const [start, end] = [{ segment: 1, offset: 0 }, { segment: 2, offset: 5 }];
    await bridge.showSide("b1", start, end);
    expect(command).toHaveBeenLastCalledWith("show_side", { bookId: "b1", start, end });
  });

  it("tells the book whose notes the AI changed", async () => {
    const listener = vi.fn();
    await bridge.subscribeAnnotations(listener);
    await emit("annotations-changed", { bookId: "b1" });
    expect(listener).toHaveBeenCalledExactlyOnceWith("b1");
  });

  it("tells the book whose board the AI changed", async () => {
    const listener = vi.fn();
    await bridge.subscribeCanvas(listener);
    await emit("canvas-changed", { bookId: "b1" });
    expect(listener).toHaveBeenCalledExactlyOnceWith("b1");
  });

  it("tells that the AI saved something to remember", async () => {
    const listener = vi.fn();
    await bridge.subscribeMemory(listener);
    await emit("memory-changed", { bookId: "b1" });
    expect(listener).toHaveBeenCalledExactlyOnceWith();
  });

  it("sends the reading time with the time zone, as minutes to add to UTC", async () => {
    vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(180);
    await bridge.recordReading("b1", 30);
    expect(command).toHaveBeenCalledWith("record_reading", { bookId: "b1", seconds: 30, utcOffsetMinutes: -180 });
    await bridge.getReadingStats();
    expect(command).toHaveBeenCalledWith("get_reading_stats", { utcOffsetMinutes: -180 });
    vi.restoreAllMocks();
  });

  it("sends the daily goal, or null to turn it off", async () => {
    await bridge.setDailyGoal(20);
    expect(command).toHaveBeenCalledWith("set_daily_goal", { minutes: 20 });
    await bridge.setDailyGoal(null);
    expect(command).toHaveBeenCalledWith("set_daily_goal", { minutes: null });
  });

  it("delivers state events until it unsubscribes", async () => {
    const listener = vi.fn();
    const next = { revision: 1, uiLanguage: "en", uiTheme: "dark" };
    const unsubscribe = await bridge.subscribe(listener);
    await emit("app-state-changed", next);
    expect(listener).toHaveBeenCalledExactlyOnceWith(next);
    unsubscribe();
    await vi.waitFor(async () => {
      listener.mockClear();
      await emit("app-state-changed", next);
      expect(listener).not.toHaveBeenCalled();
    });
  });
});
