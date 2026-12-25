import type { ReadingDay } from "../contracts";
import { weekdayOf } from "./days";

export const WEEKS = 53;

/** From how many minutes each level starts. Under a minute the day stays empty, as in the streak. */
export const LEVELS = [1, 15, 30, 60];

/** From 0 (no reading) to 4. */
export function levelOf(seconds: number): number {
  return LEVELS.filter((minutes) => seconds >= minutes * 60).length;
}

/** Tells the days of the current streak, which ends today or, before today's reading, yesterday. */
export function streakDays(days: ReadingDay[], today: number, streak: number): (day: number) => boolean {
  const readToday = days.some(({ day, seconds }) => day === today && levelOf(seconds) > 0);
  const last = readToday ? today : today - 1;
  return (day) => day <= last && day > last - streak;
}

/** First day of the board: a Sunday, so that each column is a week and the last one has today. */
export function firstDay(today: number): number {
  return today - weekdayOf(today) - (WEEKS - 1) * 7;
}

/** The day the arrow keys lead to, or `null` for any other key. */
export function nextDay(key: string, day: number, today: number): number | null {
  const steps: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 };
  const first = firstDay(today);
  if (key === "Home") return first;
  if (key === "End") return today;
  const step = steps[key];
  if (step === undefined) return null;
  const next = day + step;
  return next < first || next > today ? day : next;
}

/** The last `count` days, the ones without reading included. */
export function lastDays(days: ReadingDay[], today: number, count: number): ReadingDay[] {
  const read = new Map(days.map((day) => [day.day, day]));
  return Array.from({ length: count }, (_, index) => {
    const day = today - count + 1 + index;
    return read.get(day) ?? { day, seconds: 0, pages: 0 };
  });
}
