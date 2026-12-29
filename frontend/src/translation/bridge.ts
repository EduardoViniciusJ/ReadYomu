import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { OfflineDownload, TranslationStore } from "./contracts";

/** The part of the bridge that translates. */
export const translationBridge: TranslationStore = {
  translate: ({ text, from, to, kind }) => invoke("translate", { text, from, to, kind }),
  listTranslators: () => invoke("list_translators"),
  setTranslator: (translator, acceptOnline) => invoke("set_translator", { translator, acceptOnline }),
  setTranslationHover: (on) => invoke("set_translation_hover", { on }),
  listOfflinePackages: () => invoke("list_offline_packages"),
  downloadOfflinePackage: (id) => invoke("download_offline_package", { id }),
  cancelOfflineDownload: () => invoke("cancel_offline_download"),
  removeOfflinePackage: (id) => invoke("remove_offline_package", { id }),
  subscribeOfflineDownload: (listener) =>
    getCurrentWindow().listen<OfflineDownload>("offline-download", (event) => listener(event.payload)),
};
