import type { OcrPage } from "../contracts";
import type { OcrStatus, ScannedPages } from "../ocr/contracts";

const STEP_MS = 400;
const LISTED: OcrStatus["state"][] = ["queued", "reading", "language_missing", "failed"];
const nothing = (bookId: string): OcrStatus => ({ bookId, state: "none", done: 0, total: 0, failed: 0, language: null, standIn: null, code: null });

/** The books in `scanned` have pages to read, one each time; the others have none. */
export function sampleOcr(scanned: Partial<OcrStatus>[] = [], pages: Record<number, OcrPage> = {}): ScannedPages {
  const listeners = new Set<(status: OcrStatus) => void>();
  const known = new Map(scanned.map((one) => [one.bookId ?? "", { ...nothing(one.bookId ?? ""), ...one }]));
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const change = (bookId: string, next: Partial<OcrStatus>) => {
    const status = { ...(known.get(bookId) ?? nothing(bookId)), ...next };
    known.set(bookId, status);
    for (const listener of listeners) listener(status);
    return status;
  };
  const read = (bookId: string) => {
    const { done, total } = known.get(bookId) ?? nothing(bookId);
    if (done >= total) return void change(bookId, { state: "finished" });
    change(bookId, { state: "reading", done: done + 1 });
    timers.set(bookId, setTimeout(() => read(bookId), STEP_MS));
  };
  return {
    startOcr: async (bookId, language) => {
      clearTimeout(timers.get(bookId));
      timers.set(bookId, setTimeout(() => read(bookId), STEP_MS));
      return change(bookId, { state: "queued", ...(language && { language }) });
    },
    cancelOcr: async (bookId) => {
      clearTimeout(timers.get(bookId));
      return change(bookId, { state: "stopped" });
    },
    getOcrStatus: async (bookId) => known.get(bookId) ?? nothing(bookId),
    listOcr: async () => [...known.values()].filter(({ state }) => LISTED.includes(state)),
    getOcrPage: async (_bookId, page) => pages[page] ?? null,
    openOcrSettings: async () => {},
    subscribeOcr: async (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
