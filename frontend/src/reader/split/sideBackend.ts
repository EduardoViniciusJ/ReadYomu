import type { Backend, ReadingStep } from "../../contracts";
import { inOrder } from "../position";

/**
 * The backend as the view of the second side sees it: the same book, with a place of its own
 * that never counts as reading. `readingPlace` is where the first side is now, to start from
 * in a book that was never split.
 */
export function sideBackend(backend: Backend, readingPlace: () => Promise<unknown>): Backend {
  let bookId = "";
  let last: Promise<unknown> = Promise.resolve();
  const save = inOrder((step: ReadingStep) => backend.setSidePlace(bookId, step));
  return {
    ...backend,
    getReadingPosition: async (id) => {
      // Opened again right after closing: the last place may still be on its way to the disk.
      await last.catch(() => {});
      const saved = await backend.getSidePlace(id).catch(() => null);
      if (saved) return saved;
      await readingPlace().catch(() => {});
      return backend.getReadingPosition(id);
    },
    saveReadingPosition: async (id, step) => {
      bookId = id;
      last = save(step);
      await last;
    },
  };
}
