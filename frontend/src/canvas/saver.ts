import type { Canvas, CanvasChanges } from "../contracts";
import { changesBetween, isEmptyChange } from "./model";

const SAVE_DELAY_MS = 500;
const RETRY_MS = 5_000;

/** Rust will never take these, however many times they go. Any other failure may pass. */
const REFUSALS = new Set(["invalid_value", "invalid_color", "invalid_anchor", "invalid_book_id", "not_found", "canvas_full", "canvas_text_too_long"]);
const isRefusal = (reason: unknown) => typeof reason === "object" && reason !== null && "code" in reason && REFUSALS.has(String(reason.code));

export interface SaverEvents {
  /** Everything is on the disk. */
  saved(): void;
  /** It goes again by itself. */
  failed(reason: unknown): void;
  /** `dropped` will never be saved: the board is `saved` again. */
  refused(saved: Canvas, dropped: ReadonlySet<Canvas>): void;
}

/** One save at a time. What fails stays, and goes again a while later or with the next change. */
export function canvasSaver(bookId: string, loaded: Canvas, save: (changes: CanvasChanges) => Promise<void>, events: SaverEvents) {
  let saved = loaded;
  /** Each step not saved yet, the oldest first. */
  let waiting: Canvas[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;
  let finished = () => {};

  const schedule = (delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), delay);
  };
  const run = async () => {
    let count = waiting.length;
    for (let target = waiting[count - 1]; target; target = waiting[count - 1]) {
      const changes = changesBetween(saved, target);
      try {
        if (!isEmptyChange(changes)) await save(changes);
      } catch (reason) {
        if (!isRefusal(reason)) {
          events.failed(reason);
          return schedule(RETRY_MS);
        }
        if (count > 1) {
          // Fewer steps each time, until only the refused one is left.
          count = Math.ceil(count / 2);
          continue;
        }
        // The steps after it were made on top of it.
        const dropped = new Set(waiting);
        waiting = [];
        return events.refused(saved, dropped);
      }
      saved = target;
      waiting = waiting.slice(count);
      count = waiting.length;
    }
    events.saved();
  };
  const flush = () => {
    clearTimeout(timer);
    running ??= run().finally(() => {
      running = null;
      if (waiting.length === 0) finished();
    });
    return running;
  };
  return {
    push(canvas: Canvas) {
      if (canvas === (waiting.at(-1) ?? saved)) return;
      waiting.push(canvas);
      schedule(SAVE_DELAY_MS);
    },
    flush,
    /** Saves what is left, however long it takes. From here on `closedBoards` tells what happens. */
    close() {
      const done = new Promise<void>((resolve) => {
        finished = resolve;
      });
      events = closedBoards.add(bookId, done);
      void flush();
    },
  };
}

interface Closing {
  bookId: string;
  done: Promise<void>;
  /** The first try, whatever came of it. */
  tried: Promise<void>;
  failing: boolean;
}

/** The boards just closed that are still being saved. No screen of theirs is left to tell. */
export const closedBoards = createClosedBoards();

function createClosedBoards() {
  const boards = new Set<Closing>();
  const listeners = new Set<() => void>();
  let refused = false;
  const changed = () => listeners.forEach((listener) => listener());
  const all = (wait: (board: Closing) => Promise<void>, from: Closing[]) => Promise.all(from.map(wait));

  return {
    add(bookId: string, done: Promise<void>): SaverEvents {
      let tried = () => {};
      const board: Closing = { bookId, done, tried: new Promise((resolve) => (tried = resolve)), failing: false };
      boards.add(board);
      const end = () => {
        boards.delete(board);
        tried();
        changed();
      };
      return {
        saved: end,
        failed() {
          board.failing = true;
          tried();
          changed();
        },
        refused() {
          refused = true;
          end();
        },
      };
    },
    /** Whoever opens a board waits for its last save: it would read, and then lose, the old one. */
    saved: (bookId: string) => all(({ done }) => done, [...boards].filter((board) => board.bookId === bookId)),
    /** The list of boards waits less: only its counts could be old. */
    tried: () => all(({ tried }) => tried, [...boards]),
    notice: (): "waiting" | "refused" | null => ([...boards].some(({ failing }) => failing) ? "waiting" : refused ? "refused" : null),
    dismiss() {
      refused = false;
      changed();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
