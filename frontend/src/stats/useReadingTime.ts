import { useEffect } from "react";
import type { ReadingTime } from "../contracts";

const LOOK_MS = 1_000;
const SEND_MS = 30_000;
/** Longer between two looks means a suspended computer, not reading. */
const MAX_GAP_MS = 5_000;
/** Rust counts no more than this per send. */
const MAX_PENDING_MS = 60_000;

/**
 * Counts the time with the book open and the app in focus, and sends it about
 * every 30 s. `null` is no book. Staying on one page is reading too: there is no
 * limit of inactivity.
 */
export function useReadingTime(backend: Pick<ReadingTime, "recordReading">, bookId: string | null) {
  useEffect(() => {
    if (bookId === null) return;
    return countReading((seconds) => backend.recordReading(bookId, seconds));
  }, [backend, bookId]);
}

/**
 * Asks for the focus instead of listening to `blur`: a click in the book moves the
 * focus to its frame, which fires `blur` here while the app is still in front.
 */
export function inFront(): boolean {
  return document.visibilityState === "visible" && document.hasFocus();
}

/** Returns the function that stops counting and sends the rest. */
function countReading(send: (seconds: number) => Promise<void>): () => void {
  let last = performance.now();
  let wasInFront = inFront();
  let pending = 0;
  let sinceSend = 0;
  const keep = (ms: number) => {
    pending = Math.min(pending + ms, MAX_PENDING_MS);
  };

  const flush = () => {
    sinceSend = 0;
    const seconds = Math.floor(pending / 1_000);
    if (seconds === 0) return;
    pending -= seconds * 1_000;
    // What was not saved goes with the next send.
    send(seconds).catch(() => keep(seconds * 1_000));
  };

  const look = () => {
    const now = performance.now();
    const gap = now - last;
    last = now;
    const isInFront = inFront();
    if (wasInFront && isInFront && gap <= MAX_GAP_MS) {
      keep(gap);
      sinceSend += gap;
    }
    if (sinceSend >= SEND_MS || (wasInFront && !isInFront)) flush();
    wasInFront = isInFront;
  };

  const timer = setInterval(look, LOOK_MS);
  return () => {
    clearInterval(timer);
    look();
    flush();
  };
}
