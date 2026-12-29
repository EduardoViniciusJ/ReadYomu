import { useEffect, useRef, useState } from "react";
import type { ReadingTime } from "../contracts";
import type { BookLocation } from "./types";

/** Seconds to read the whole book at the pace of the user, from the time left at `progress`. */
function wholeBook(secondsLeft: number | undefined, progress: number): number | null {
  return secondsLeft === undefined || progress >= 1 ? null : secondsLeft / (1 - progress);
}

/** Seconds left in the chapter, or null when the book has no chapters or there is too little reading to tell. */
export function chapterSeconds(bookSeconds: number | null, location: BookLocation | null): number | null {
  const end = location?.chapterEnd;
  if (bookSeconds === null || !location || end == null || !(end > location.progress)) return null;
  return Math.round(bookSeconds * (end - location.progress));
}

/**
 * The time left in the chapter on screen and, for the table of contents, to read the whole book.
 * The pace is Rust's, asked again at each chapter; it is about `reading`, where the reading is,
 * which in the split screen may not be what is on screen.
 */
export function useChapterTime(backend: Pick<ReadingTime, "getReadingStats">, bookId: string, location: BookLocation | null, reading = location): { chapterSeconds: number | null; bookSeconds: number | null } {
  const [bookSeconds, setBookSeconds] = useState<number | null>(null);
  const latest = useRef(reading);
  latest.current = reading;
  // foliate may tell the first place before it has a size: its progress is not a number then.
  const hasChapters = reading?.chapterEnd != null && Number.isFinite(reading.progress);
  const chapter = reading?.tocHref;
  useEffect(() => {
    if (!hasChapters) return;
    let gone = false;
    const progress = latest.current?.progress ?? 0;
    backend.getReadingStats().then(
      ({ books }) => !gone && setBookSeconds(wholeBook(books.find((book) => book.bookId === bookId)?.secondsLeft, progress)),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [backend, bookId, hasChapters, chapter]);
  return { chapterSeconds: chapterSeconds(bookSeconds, location), bookSeconds };
}
