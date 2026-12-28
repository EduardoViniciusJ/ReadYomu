import { type RefObject, useEffect } from "react";
import type { AiPassages, PassagePlace, PassageRequest } from "../../contracts";
import type { BookViewControls } from "../types";

/**
 * Tells the app where the passages the AI wants to highlight are. The page on screen does not
 * move. One at a time: a long passage of a PDF draws the text of many pages.
 */
export function usePassageRequests(backend: AiPassages, bookId: string, controls: RefObject<BookViewControls | null>) {
  useEffect(() => {
    let gone = false;
    let last: Promise<void> = Promise.resolve();
    const find = async (passage: PassageRequest): Promise<PassagePlace> => {
      if (gone || passage.bookId !== bookId) return null;
      return (await controls.current?.locate?.(passage)) ?? null;
    };
    const subscription = backend.subscribePassages((passage) => {
      const arrived = performance.now();
      const answer = async () => {
        // The ones before it took too long: the app already gave up.
        if (performance.now() - arrived >= passage.waitMs) return;
        await backend.placePassage(passage.requestId, await find(passage).catch(() => null));
      };
      last = last
        .then(answer)
        // Too late: the AI already heard that it failed.
        .catch(() => {});
    });
    // Without it, the app tells the AI that the reader did not answer.
    subscription.catch(() => {});
    return () => {
      gone = true;
      subscription.then((unsubscribe) => unsubscribe()).catch(() => {});
    };
  }, [backend, bookId, controls]);
}
