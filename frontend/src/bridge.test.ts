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

  it("sends the chosen language", async () => {
    await bridge.setUiLanguage("en");
    expect(command).toHaveBeenCalledWith("set_ui_language", { language: "en" });
  });

  it("sends the chosen theme", async () => {
    await bridge.setUiTheme("light");
    expect(command).toHaveBeenCalledWith("set_ui_theme", { theme: "light" });
  });

  it("sends every reading setting", async () => {
    const settings = { font: "sans", fontSize: 20, lineSpacing: 180, columnWidth: 720, pageTheme: "sepia", pdfZoom: 150 } as const;
    await bridge.setReadingSettings(settings);
    expect(command).toHaveBeenCalledWith("set_reading_settings", { settings });
  });

  it("lists, opens and removes books", async () => {
    await bridge.listBooks();
    expect(command).toHaveBeenLastCalledWith("list_books", {});
    await bridge.openBook("b1");
    expect(command).toHaveBeenLastCalledWith("open_book", { bookId: "b1" });
    await bridge.removeBook("b1", true);
    expect(command).toHaveBeenLastCalledWith("remove_book", { bookId: "b1", keepNotes: true });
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

  it("reads the files of a book and the reading position", async () => {
    await bridge.listBookFiles("b1");
    expect(command).toHaveBeenLastCalledWith("list_book_files", { bookId: "b1" });
    await bridge.readBookFile("b1", "OEBPS/one.xhtml");
    expect(command).toHaveBeenLastCalledWith("read_book_file", { bookId: "b1", path: "OEBPS/one.xhtml" });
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
