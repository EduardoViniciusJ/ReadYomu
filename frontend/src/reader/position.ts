import type { ReadingStep } from "../contracts";

/** Runs `save` one call at a time: two at once could reach the disk in the wrong order. */
const waiting = new Set<Promise<void>>();

/** Resolves once every write made through `inOrder`, queued ones too, has ended. */
export async function writesDone(): Promise<void> {
  while (waiting.size > 0) await Promise.all(waiting);
}

export function inOrder<T>(save: (value: T) => Promise<unknown>): (value: T) => Promise<unknown> {
  let running: Promise<void> | null = null;
  return (value) => {
    const turn = running ? running.then(() => save(value)) : save(value);
    const settled: Promise<void> = turn
      .then(() => {}, () => {})
      .then(() => {
        waiting.delete(settled);
        if (running === settled) running = null;
      });
    running = settled;
    waiting.add(settled);
    return turn;
  };
}

/**
 * Saves the position at most once per `delayMs` of quiet; `flush` saves what is pending now.
 * Reading and jumping never mix in one save: Rust counts only the first as read.
 */
export function positionSaver(save: (position: ReadingStep) => Promise<unknown>, delayMs: number) {
  const saveInOrder = inOrder(save);
  let pending: ReadingStep | null = null;
  let last: Promise<unknown> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    if (pending) {
      last = saveInOrder(pending);
      // Whoever does not wait for it has nothing to do about a failure.
      last.catch(() => {});
    }
    pending = null;
    return last;
  };
  return {
    push(position: ReadingStep) {
      if (pending && pending.arrivedBy !== position.arrivedBy) flush();
      pending = position;
      clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    flush,
  };
}
