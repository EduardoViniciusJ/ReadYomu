// Back and forward between the places of the open book, as in a browser. Only jumps get
// here (a link, the table of contents, a search result); turning pages does not.
import type { BookPlace } from "./types";

export type HistoryPlace = Omit<BookPlace, "quote">;

/** Older places than these are forgotten. */
export const MOST_PLACES = 100;

/**
 * `here` is where the view says it is. It takes a moment to know that a jump arrived:
 * until `arrived()`, the history goes by where it sent the reader.
 */
export class PlaceHistory {
  #back: HistoryPlace[] = [];
  #forward: HistoryPlace[] = [];
  /** Where the reader is being taken. Only the way of a jump is "unknown". */
  #heading: HistoryPlace | "unknown" | null = null;

  /** The reader is about to jump from here. */
  leave(here: HistoryPlace | null): void {
    const from = this.#now(here) ?? here;
    this.#heading = "unknown";
    this.#forward = [];
    if (from) keep(this.#back, from);
  }

  /** The view told a new place. */
  arrived(): void {
    this.#heading = null;
  }

  /** Where to go, or null when there is nowhere. */
  back(here: HistoryPlace | null): HistoryPlace | null {
    return this.#go(this.#back, this.#forward, here);
  }

  forward(here: HistoryPlace | null): HistoryPlace | null {
    return this.#go(this.#forward, this.#back, here);
  }

  canGoBack(here: HistoryPlace | null): boolean {
    return this.#leadsAway(this.#back, here);
  }

  canGoForward(here: HistoryPlace | null): boolean {
    return this.#leadsAway(this.#forward, here);
  }

  #go(from: HistoryPlace[], to: HistoryPlace[], here: HistoryPlace | null): HistoryPlace | null {
    const now = this.#now(here);
    let target = from.pop();
    while (target && isSame(target, now)) target = from.pop();
    if (!target) return null;
    if (now) keep(to, now);
    this.#heading = target;
    return target;
  }

  /** Null in the middle of a jump: nobody knows where it lands. */
  #now(here: HistoryPlace | null): HistoryPlace | null {
    return this.#heading === "unknown" ? null : (this.#heading ?? here);
  }

  #leadsAway(places: HistoryPlace[], here: HistoryPlace | null): boolean {
    const now = this.#now(here);
    return places.some((place) => !isSame(place, now));
  }
}

/** The CFI may be written in more than one way for the same place. */
function isSame(a: HistoryPlace, b: HistoryPlace | null | undefined): boolean {
  return a.segment === b?.segment && a.offset === b.offset && a.x === b.x;
}

function keep(places: HistoryPlace[], place: HistoryPlace) {
  if (isSame(place, places.at(-1))) return;
  places.push(place);
  if (places.length > MOST_PLACES) places.shift();
}
