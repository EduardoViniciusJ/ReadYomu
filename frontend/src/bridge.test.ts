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

  it("has no books until the import exists", async () => {
    expect(await bridge.listBooks()).toEqual([]);
  });

  it("cannot open books until Rust delivers their files", async () => {
    await expect(bridge.listBookFiles("b1")).rejects.toEqual({ code: "reader_unavailable" });
    await expect(bridge.readBookFile("b1", "OEBPS/one.xhtml")).rejects.toEqual({ code: "reader_unavailable" });
    await expect(bridge.readBookRange("b1", 0, 10)).rejects.toEqual({ code: "reader_unavailable" });
    expect(command).not.toHaveBeenCalled();
  });

  it("searches a book page by page", async () => {
    const page = { hits: [], nextCursor: null };
    command.mockReturnValueOnce(page);
    expect(await bridge.searchBook("b1", "coração", "3.10")).toEqual(page);
    expect(command).toHaveBeenCalledWith("search_book", { bookId: "b1", query: "coração", cursor: "3.10" });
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
