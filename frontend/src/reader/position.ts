import type { ReadingPosition } from "../contracts";

/** Runs `save` one call at a time: two at once could reach the disk in the wrong order. */
export function inOrder<T>(save: (value: T) => Promise<unknown>): (value: T) => Promise<unknown> {
  let running: Promise<void> | null = null;
  return (value) => {
    const turn = running ? running.then(() => save(value)) : save(value);
    const settled: Promise<void> = turn
      .then(() => {}, () => {})
      .then(() => {
        if (running === settled) running = null;
      });
    running = settled;
    return turn;
  };
}

/** Saves the position at most once per `delayMs` of quiet; `flush` saves what is pending now. */
export function positionSaver(save: (position: ReadingPosition) => Promise<void>, delayMs: number) {
  let pending: ReadingPosition | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    if (pending) save(pending).catch(() => {});
    pending = null;
  };
  return {
    push(position: ReadingPosition) {
      pending = position;
      clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    flush,
  };
}
