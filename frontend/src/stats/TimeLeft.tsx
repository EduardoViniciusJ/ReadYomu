import { useEffect, useState } from "react";
import type { ReadingStats, ReadingTime } from "../contracts";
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

/** The time left of one book. Shows nothing until it knows, and if it cannot know. */
export function BookTimeLeft({ backend, bookId, t }: BookTimeLeftProps) {
  const [books, setBooks] = useState<ReadingStats["books"] | null>(null);
  useEffect(() => {
    let gone = false;
    backend.getReadingStats().then(
      (stats) => {
        if (!gone) setBooks(stats.books);
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [backend]);
  return books && <TimeLeft seconds={books.find((book) => book.bookId === bookId)?.secondsLeft} t={t} />;
}
