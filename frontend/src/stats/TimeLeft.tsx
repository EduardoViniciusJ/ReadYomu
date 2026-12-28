import { useEffect, useState } from "react";
import type { ReadingTime } from "../contracts";
import type { Messages } from "../i18n";
import { duration } from "./days";

/** `undefined` while there is too little reading to tell. */
export function TimeLeft({ seconds, t }: { seconds: number | undefined; t: Messages }) {
  return (
    <p className="text-xs text-muted-foreground">
      {seconds === undefined ? t.noEstimate : `${t.timeLeft} ${duration(Math.max(seconds, 60))}`}
    </p>
  );
}

interface BookTimeLeftProps {
  backend: Pick<ReadingTime, "getReadingStats">;
  bookId: string;
  t: Messages;
}

/** The seconds left of each book with enough reading to tell; `null` until it knows. */
export function useSecondsLeft(backend: Pick<ReadingTime, "getReadingStats">): ReadonlyMap<string, number> | null {
  const [books, setBooks] = useState<ReadonlyMap<string, number> | null>(null);
  useEffect(() => {
    let gone = false;
    backend.getReadingStats().then(
      (stats) => {
        if (!gone) setBooks(new Map(stats.books.map(({ bookId, secondsLeft }) => [bookId, secondsLeft])));
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [backend]);
  return books;
}

/** The time left of one book. Shows nothing until it knows, and if it cannot know. */
export function BookTimeLeft({ backend, bookId, t }: BookTimeLeftProps) {
  const left = useSecondsLeft(backend);
  return left && <TimeLeft seconds={left.get(bookId)} t={t} />;
}
