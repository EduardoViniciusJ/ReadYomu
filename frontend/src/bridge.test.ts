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
    command.mockReturnValueOnce({ revision: 0, uiLanguage: "pt-BR" });
    expect(await bridge.getState()).toEqual({ revision: 0, uiLanguage: "pt-BR" });
    expect(command).toHaveBeenCalledWith("get_state", {});
  });

  it("sends the chosen language", async () => {
    await bridge.setUiLanguage("en");
    expect(command).toHaveBeenCalledWith("set_ui_language", { language: "en" });
  });

  it("delivers state events until it unsubscribes", async () => {
    const listener = vi.fn();
    const next = { revision: 1, uiLanguage: "en" };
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
