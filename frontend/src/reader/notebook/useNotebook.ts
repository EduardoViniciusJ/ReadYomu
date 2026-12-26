import { useEffect, useMemo, useState } from "react";
import type { Backend } from "../../contracts";
import { notebookSaver } from "./saver";

export const SAVE_DELAY_MS = 500;

export interface Notebook {
  /** Null until it loads: typing before that would replace what is saved. */
  text: string | null;
  change(text: string): void;
  /** Saves now what is pending. */
  flush(): void;
}

/** Lives in the reader, not in the tab: changing tabs keeps the text and the pending save. */
export function useNotebook(backend: Backend, bookId: string, onError: (reason: unknown) => void): Notebook {
  const [text, setText] = useState<string | null>(null);
  const saver = useMemo(
    () => notebookSaver((body) => backend.setNotebook(bookId, body), onError, SAVE_DELAY_MS),
    [backend, bookId, onError],
  );

  useEffect(() => {
    let gone = false;
    setText(null);
    backend.getNotebook(bookId).then(
      (saved) => !gone && setText(saved),
      (reason: unknown) => !gone && onError(reason),
    );
    return () => {
      gone = true;
    };
  }, [backend, bookId, onError]);

  useEffect(() => {
    const onHidden = () => document.visibilityState === "hidden" && saver.flush();
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      // The book is closing.
      saver.flush();
    };
  }, [saver]);

  const change = (next: string) => {
    setText(next);
    saver.push(next);
  };
  return { text, change, flush: saver.flush };
}
