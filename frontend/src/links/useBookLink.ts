// A link of an exported note: asks Rust for it and takes the app to its book.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Backend, BookLinkTarget, BookSummary } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey } from "../i18n";

/** A note being written, with text not saved yet (NoteForm marks itself). */
const UNSAVED = "form[data-unsaved='true']";

export function useBookLink(backend: Backend, reading: string | null, read: (book: BookSummary) => void) {
  const [target, setTarget] = useState<BookLinkTarget | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  /** The link waiting for the user, because of an unsaved note. */
  const [held, setHeld] = useState<BookLinkTarget | null>(null);
  const app = useRef({ reading, read });
  app.current = { reading, read };
  /** Links are numbered as they arrive; only the newest one with an answer counts. */
  const arrivals = useRef(0);
  const newest = useRef(0);
  /** Books open one at a time, so Rust ends with the one on the screen. */
  const opening = useRef(Promise.resolve());
  const alive = useRef(false);

  const go = useCallback((found: BookLinkTarget, mine: number, anyway = false) => {
    const stale = () => mine !== newest.current || !alive.current;
    const open = async () => {
      if (stale()) return;
      if (found.bookId !== app.current.reading) {
        const book = await backend.openBook(found.bookId);
        // The user may have started a note while the book was opening.
        const writing = !anyway && document.querySelector(UNSAVED) !== null;
        if (stale() || writing) {
          if (!stale()) setHeld(found);
          // Rust now shows the AI tools this book: give them back what is on screen.
          const shown = app.current.reading;
          await (shown ? backend.openBook(shown) : backend.closeBook(found.bookId));
          return;
        }
        app.current.reading = book.id;
        app.current.read(book);
      }
      setTarget(found);
    };
    opening.current = opening.current.then(open).catch((reason: unknown) => {
      if (!stale()) setProblem(errorKey(reason));
    });
  }, [backend]);

  const follow = useCallback(async () => {
    const mine = ++arrivals.current;
    let found: BookLinkTarget | null = null;
    let failure: MessageKey | null = null;
    try {
      found = await backend.takeBookLink();
    } catch (reason) {
      failure = errorKey(reason);
    }
    // An empty answer cancels nothing, and an older one comes too late.
    if ((!found && !failure) || !alive.current || mine < newest.current) return;
    newest.current = mine;
    closeDialogs();
    setTarget(null);
    setHeld(null);
    setProblem(failure);
    if (!found) return;
    if (document.querySelector(UNSAVED)) setHeld(found);
    else go(found, mine);
  }, [backend, go]);

  useEffect(() => {
    alive.current = true;
    const subscription = backend.subscribeBookLinks(() => void follow());
    // After listening, so no link falls in between; one may be waiting since the start.
    subscription.catch(() => {}).finally(() => void follow());
    return () => {
      alive.current = false;
      subscription.then((unsubscribe) => unsubscribe()).catch(() => {});
    };
  }, [backend, follow]);

  // Leaving the book forgets where the link pointed.
  useEffect(() => {
    setTarget((waiting) => (waiting && waiting.bookId === reading ? waiting : null));
  }, [reading]);

  return {
    target,
    problem,
    held: held !== null,
    openAnyway: () => {
      setHeld(null);
      if (held) go(held, newest.current, true);
    },
    cancel: () => setHeld(null),
    /** The reader went there, or the user went elsewhere first. */
    done: useCallback(() => setTarget(null), []),
    dismiss: () => setProblem(null),
  };
}

/** A modal dialog would cover the book and the warning, and take every click. */
function closeDialogs() {
  for (const dialog of document.querySelectorAll<HTMLDialogElement>("dialog[open]")) dialog.close();
}
