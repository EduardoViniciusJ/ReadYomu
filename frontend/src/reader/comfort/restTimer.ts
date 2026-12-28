// The reminder to rest. Apart from the reading time of the statistics, which it does not touch.
import type { ComfortSettings } from "../../contracts";

/** Longer between two looks means a suspended computer. */
export const MAX_GAP_MS = 5_000;
/** This long without reading was already a rest. */
export const RESTED_MS = 5 * 60_000;
export const SNOOZE_MS = 5 * 60_000;

export interface RestTimer {
  /** Read since the last rest. */
  worked: number;
  /** Without reading, without a break. */
  away: number;
}

export const NEW_TIMER: RestTimer = { worked: 0, away: 0 };

type Rest = ComfortSettings["rest"];

/** `elapsed` passed since the last look; `reading` is a book open with the app in front. */
export function tick(timer: RestTimer, elapsed: number, reading: boolean, rest: Rest): RestTimer {
  if (!rest.enabled) return NEW_TIMER;
  if (reading && elapsed <= MAX_GAP_MS) return { worked: timer.worked + elapsed, away: 0 };
  const away = timer.away + elapsed;
  return away >= RESTED_MS ? NEW_TIMER : { worked: timer.worked, away };
}

export function isDue(timer: RestTimer, rest: Rest): boolean {
  return rest.enabled && timer.worked >= rest.minutes * 60_000;
}

/** Asks again in 5 minutes of reading. */
export function snooze(timer: RestTimer, rest: Rest): RestTimer {
  return { ...timer, worked: Math.max(rest.minutes * 60_000 - SNOOZE_MS, 0) };
}
