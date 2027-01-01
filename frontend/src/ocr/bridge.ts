import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { OcrStatus, ScannedPages } from "./contracts";

/** The part of the bridge that reads scanned pages. */
export const ocrBridge: ScannedPages = {
  startOcr: (bookId, language) => invoke("start_ocr", { bookId, language }),
  cancelOcr: (bookId) => invoke("cancel_ocr", { bookId }),
  getOcrStatus: (bookId) => invoke("get_ocr_status", { bookId }),
  listOcr: () => invoke("list_ocr"),
  getOcrPage: (bookId, page) => invoke("get_ocr_page", { bookId, page }),
  openOcrSettings: () => invoke("open_ocr_settings"),
  subscribeOcr: (listener) => getCurrentWindow().listen<OcrStatus>("ocr-progress", (event) => listener(event.payload)),
};
