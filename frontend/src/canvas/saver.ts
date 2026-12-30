import type { Canvas, CanvasChanges } from "../contracts";
import { mergeCanvas } from "./merge";
import { changesBetween, isEmptyChange } from "./model";

const SAVE_DELAY_MS = 500;
const RETRY_MS = 5_000;

/** Rust will never take these, however many times they go. Any other failure may pass. */
const REFUSALS = new Set(["invalid_value", "invalid_color", "invalid_anchor", "invalid_book_id", "not_found", "canvas_full", "canvas_text_too_long"]);
const codeOf = (reason: unknown) => (typeof reason === "object" && reason !== null && "code" in reason ? String(reason.code) : null);
const isRefusal = (reason: unknown) => REFUSALS.has(codeOf(reason) ?? "");

export interface SaverEvents {
  /** Everything is on the disk. */
  saved(): void;
  /** It goes again by itself. */
  failed(reason: unknown): void;
  /** `dropped` will never be saved: the board is `saved` again. */
  refused(saved: Canvas, dropped: ReadonlySet<Canvas>): void;
  /** The board with what the AI did, and with all that was pushed. `full`: some of the AI did not fit. */
  refreshed(canvas: Canvas, full: boolean): void;
}

interface Step {
  canvas: Canvas;
  /** As it was before, each time what the AI did joined it. The history may know any of them. */
  before: Canvas[];
}

/** One save at a time. What fails stays, and goes again a while later or with the next change. */
export function canvasSaver(
  bookId: string,
  loaded: Canvas,
  { load, save }: { load(): Promise<Canvas>; save(changes: CanvasChanges): Promise<void> },
  events: SaverEvents,
) {
  let saved = loaded;
  /** Each step not saved yet, the oldest first. */
  let waiting: Step[] = [];
  /** The AI changed the disk since it was read. */
  let stale = false;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let again: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;
  let finished = () => {};

  const schedule = (delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), delay);
  };
  const latest = () => waiting.at(-1)?.canvas ?? saved;
  /** Never while a save runs: the disk would be neither the one before nor the one after. */
  const reload = async (): Promise<boolean> => {
    stale = false;
    let disk: Canvas;
    try {
      disk = await load();
    } catch {
      if (!closed) again = setTimeout(refresh, RETRY_MS);
      return false;
    }
    const base = saved;
    let full = false;
    saved = mergeCanvas(base, base, disk);
    waiting = waiting.map(({ canvas, before }) => ({
      canvas: mergeCanvas(base, canvas, saved, () => (full = true)),
      before: [...before, canvas],
    }));
    events.refreshed(latest(), full);
    return true;
  };
  const run = async () => {
    do {
      if (stale) await reload();
    } while ((await saveAll()) && stale);
  };
  /** False when it stopped to try again later. */
  const saveAll = async (): Promise<boolean> => {
    let count = waiting.length;
    /** Already read again because it was full. */
    let reread = false;
    for (let target = waiting[count - 1]?.canvas; target; target = waiting[count - 1]?.canvas) {
      const changes = changesBetween(saved, target);
      try {
        if (!isEmptyChange(changes)) await save(changes);
      } catch (reason) {
        // The AI took the last places: with the disk in hand, what the user did goes first.
        const full = codeOf(reason) === "canvas_full" && !reread;
        if (full && (await reload())) {
          reread = true;
          count = waiting.length;
          continue;
        }
        if (full || !isRefusal(reason)) {
          events.failed(reason);
          schedule(RETRY_MS);
          return false;
        }
        if (count > 1) {
          // Fewer steps each time, until only the refused one is left.
          count = Math.ceil(count / 2);
          continue;
        }
        // The steps after it were made on top of it.
        const dropped = new Set(waiting.flatMap(({ canvas, before }) => [canvas, ...before]));
        waiting = [];
        events.refused(saved, dropped);
        return true;
      }
      saved = target;
      waiting = waiting.slice(count);
      count = waiting.length;
    }
    events.saved();
    return true;
  };
  const flush = () => {
    clearTimeout(timer);
    running ??= run().finally(() => {
      running = null;
      if (stale) return void flush();
      if (waiting.length === 0) finished();
    });
    return running;
  };
  /** The AI changed the disk: shows it as soon as no save is running. */
  function refresh() {
    if (closed) return;
    stale = true;
    void flush();
  }
  return {
    push(canvas: Canvas) {
      if (canvas === latest()) return;
      waiting.push({ canvas, before: [] });
      schedule(SAVE_DELAY_MS);
    },
    flush,
    refresh,
    /** Saves what is left, however long it takes. From here on `closedBoards` tells what happens. */
    close() {
      const done = new Promise<void>((resolve) => {
        finished = resolve;
      });
      events = closedBoards.add(bookId, done);
      closed = true;
      stale = false;
      clearTimeout(again);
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
        // No screen to show it.
        refreshed() {},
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
