// When the warm light is on. Times are minutes since midnight, in the user's clock.
import type { ComfortSettings } from "../../contracts";

/** An end before the start goes past midnight; the same start and end is never on. */
export function warmActive({ mode, from, to }: ComfortSettings["warm"], now: number): boolean {
  if (mode !== "schedule") return mode === "on";
  if (from <= to) return now >= from && now < to;
  return now >= from || now < to;
}

export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

const two = (value: number) => String(value).padStart(2, "0");

/** `1320` is "22:00", as a time field writes it. */
export function toClock(minutes: number): string {
  return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

/** Null for what is not a whole time of day, such as a field half typed. */
export function fromClock(clock: string): number | null {
  const found = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock);
  return found ? Number(found[1]) * 60 + Number(found[2]) : null;
}
