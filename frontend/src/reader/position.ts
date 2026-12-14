import type { ReadingPosition } from "../contracts";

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
