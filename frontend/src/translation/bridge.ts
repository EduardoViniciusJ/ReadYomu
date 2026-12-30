import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { DictionaryStore, OfflineDownload, TranslationStore } from "./contracts";

/** The part of the bridge that translates. */
export const translationBridge: TranslationStore = {
  translate: ({ text, from, to, kind }) => invoke("translate", { text, from, to, kind }),
  listTranslators: () => invoke("list_translators"),
  setTranslator: (translator, acceptOnline) => invoke("set_translator", { translator, acceptOnline }),
  setTranslationHover: (on) => invoke("set_translation_hover", { on }),
  setTranslationTarget: (target) => invoke("set_translation_target", { target }),
  listOfflinePackages: () => invoke("list_offline_packages"),
  downloadOfflinePackage: (id) => invoke("download_offline_package", { id }),
  cancelOfflineDownload: () => invoke("cancel_offline_download"),
  removeOfflinePackage: (id) => invoke("remove_offline_package", { id }),
  subscribeOfflineDownload: (listener) =>
    getCurrentWindow().listen<OfflineDownload>("offline-download", (event) => listener(event.payload)),
};

/** The part of the bridge that looks up words. */
export const dictionaryBridge: DictionaryStore = {
  lookUpWord: ({ word, from, to, translation }) => invoke("look_up_word", { word, from, to, translation }),
  listDictionaries: () => invoke("list_dictionaries"),
  importDictionary: (from, to) => invoke("import_dictionary", { from, to }),
  removeDictionary: (id) => invoke("remove_dictionary", { id }),
  setDictionaryEnabled: (id, enabled) => invoke("set_dictionary_enabled", { id, enabled }),
};
