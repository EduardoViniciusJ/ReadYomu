/** Undo and redo, in memory. Each step is a whole value; what did not change is shared. */
export interface History<T> {
  past: T[];
  now: T;
  future: T[];
  /** Steps in a row with the same mark count as one, such as a key held down. */
  mark: string | null;
}

export const MAX_STEPS = 100;

export const startHistory = <T>(now: T): History<T> => ({ past: [], now, future: [], mark: null });

export function step<T>(history: History<T>, next: T, mark: string | null = null): History<T> {
  if (next === history.now) return history;
  const same = mark !== null && mark === history.mark;
  return { past: same ? history.past : [...history.past, history.now].slice(-MAX_STEPS), now: next, future: [], mark };
}

export function undo<T>({ past, now, future }: History<T>): History<T> {
  const before = past.at(-1);
  return before === undefined ? { past, now, future, mark: null } : { past: past.slice(0, -1), now: before, future: [now, ...future], mark: null };
}

export function redo<T>({ past, now, future }: History<T>): History<T> {
  const [after, ...rest] = future;
  return after === undefined ? { past, now, future, mark: null } : { past: [...past, now], now: after, future: rest, mark: null };
}
