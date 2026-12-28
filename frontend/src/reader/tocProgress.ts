import type { TocItem } from "./types";

/** How far the user is in one entry of the table of contents. */
export interface EntryProgress {
  /** From 0 to 1. */
  done: number;
  /** Null when the entry is over or there is too little reading to tell. */
  secondsLeft: number | null;
}

/** An entry in reading order; `after` is the row that follows its subentries. */
interface Row {
  item: TocItem;
  after: number;
}

/**
 * Progress and time left of each entry that has a span of its own. `progress` and the `start` of
 * the entries are on the same scale; `bookSeconds` is the time to read the whole book.
 * An entry goes up to the next one that is not inside it. Linear in the size of the table, which
 * comes from the file of the book.
 */
export function tocProgress(toc: TocItem[], progress: number, bookSeconds: number | null): Map<TocItem, EntryProgress> {
  const result = new Map<TocItem, EntryProgress>();
  if (!Number.isFinite(progress)) return result;
  const rows = rowsOf(toc);
  const ends = nextStarts(rows);
  const unsure = sharedPlaces(rows);
  rows.forEach(({ item, after }, index) => {
    const { start } = item;
    const end = ends[after] ?? 1;
    if (start === undefined || unsure.has(index) || !(end > start)) return;
    const done = Math.min(1, Math.max(0, (progress - start) / (end - start)));
    const known = bookSeconds !== null && progress < end;
    result.set(item, { done, secondsLeft: known ? Math.round(bookSeconds * (end - Math.max(start, progress))) : null });
  });
  return result;
}

/** The same table, each entry with where it starts, when the view can tell. */
export function withStarts(items: TocItem[], startOf: (href: string) => number | undefined): TocItem[] {
  return items.map((item) => {
    const start = startOf(item.href);
    const subitems = item.subitems && withStarts(item.subitems, startOf);
    return { ...item, subitems, ...(start !== undefined && { start }) };
  });
}

function rowsOf(items: TocItem[], rows: Row[] = []): Row[] {
  for (const item of items) {
    const row = { item, after: 0 };
    rows.push(row);
    rowsOf(item.subitems ?? [], rows);
    row.after = rows.length;
  }
  return rows;
}

/** For each row, where the first entry with a place from there on starts; the end of the book is 1. */
function nextStarts(rows: Row[]): number[] {
  const starts = new Array<number>(rows.length + 1).fill(1);
  for (let index = rows.length - 1; index >= 0; index--) starts[index] = rows[index]?.item.start ?? starts[index + 1] ?? 1;
  return starts;
}

/**
 * Rows that start where another one, neither around nor inside them, also does: two chapters in
 * one file of an EPUB, where nothing tells where the first ends.
 */
function sharedPlaces(rows: Row[]): Set<number> {
  const places = new Map<number, number[]>();
  rows.forEach(({ item }, index) => {
    if (item.start === undefined) return;
    const same = places.get(item.start);
    if (same) same.push(index);
    else places.set(item.start, [index]);
  });
  const shared = new Set<number>();
  for (const same of places.values()) {
    const last = same.at(-1) ?? 0;
    // Where the narrowest of the earlier ones stops: past it, they are not all around this one.
    let around = rows.length;
    for (const index of same) {
      const after = rows[index]?.after ?? 0;
      if (index >= around || last >= after && index !== last) shared.add(index);
      around = Math.min(around, after);
    }
  }
  return shared;
}
