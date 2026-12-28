// Rust counts days from 1970-01-01 in the user's time zone. Here they are only
// shown, always in UTC: in the local zone, Brazil would see the day before.
import type { UiLanguage } from "../contracts";

const DAY_MS = 86_400_000;

/** Minutes to add to UTC to get the local time. JavaScript gives the opposite: +180 in Brasília. */
export function utcOffsetMinutes(now = new Date()): number {
  return 0 - now.getTimezoneOffset();
}

export function dateOfDay(day: number): Date {
  return new Date(day * DAY_MS);
}

export function yearOf(day: number): number {
  return dateOfDay(day).getUTCFullYear();
}

/** 0 is Sunday; 1970-01-01 was a Thursday. */
export function weekdayOf(day: number): number {
  return (day + 4) % 7;
}

export function formatDay(day: number, language: UiLanguage, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(language, { ...options, timeZone: "UTC" }).format(dateOfDay(day));
}

/** `1 h 20 min`, the same in every language of the interface. */
export function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes} min`;
  return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
}
