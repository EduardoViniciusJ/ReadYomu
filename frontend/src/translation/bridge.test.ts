import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bridge } from "../bridge";

const command = vi.fn();
beforeEach(() => {
  mockWindows("main");
  mockIPC(command, { shouldMockEvents: true });
});
afterEach(() => {
  clearMocks();
  command.mockReset();
});

it("asks with the names the commands have", async () => {
  const request = { text: "Hi.", from: null, to: "pt-BR", kind: "sentence" } as const;
  await bridge.translate(request);
  await bridge.listTranslators();
  await bridge.setTranslator("google", true);
  await bridge.setTranslationHover(false);
  await bridge.listOfflinePackages();
  await bridge.downloadOfflinePackage("en-pt");
  await bridge.cancelOfflineDownload();
  await bridge.removeOfflinePackage("en-pt");
  expect(command.mock.calls).toEqual([
    ["translate", request],
    ["list_translators", {}],
    ["set_translator", { translator: "google", acceptOnline: true }],
    ["set_translation_hover", { on: false }],
    ["list_offline_packages", {}],
    ["download_offline_package", { id: "en-pt" }],
    ["cancel_offline_download", {}],
    ["remove_offline_package", { id: "en-pt" }],
  ]);
});

it("asks the dictionaries with the names the commands have", async () => {
  const request = { word: "went", from: "en", to: "pt-BR", translation: "Ele foi." };
  await bridge.lookUpWord(request);
  await bridge.listDictionaries();
  await bridge.importDictionary("en", "pt");
  await bridge.removeDictionary("x");
  await bridge.setDictionaryEnabled("en-pt", false);
  expect(command.mock.calls).toEqual([
    ["look_up_word", request],
    ["list_dictionaries", {}],
    ["import_dictionary", { from: "en", to: "pt" }],
    ["remove_dictionary", { id: "x" }],
    ["set_dictionary_enabled", { id: "en-pt", enabled: false }],
  ]);
});

it("hears how the download goes until it unsubscribes", async () => {
  const listener = vi.fn();
  const stop = await bridge.subscribeOfflineDownload(listener);
  const event = { id: "en-pt", done: 5, total: 10, stage: "downloading", code: null };
  await emit("offline-download", event);
  expect(listener.mock.calls).toEqual([[event]]);
  stop();
  await emit("offline-download", event);
  expect(listener).toHaveBeenCalledTimes(1);
});
