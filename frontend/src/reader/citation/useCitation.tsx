import { useRef, useState } from "react";
import type { Backend, BookFormat, CitationDraft } from "../../contracts";
import type { Messages } from "../../i18n";
import type { BookSelection } from "../types";
import { CitationDialog } from "./CitationDialog";
import { type CitedPassage, passageOf } from "./passage";

interface Options {
  backend: Backend;
  bookId: string;
  format: BookFormat;
  /** Takes what failed, and names it itself. */
  onError: (reason: unknown) => void;
  /** The keyboard goes back to the book. */
  onClosed: () => void;
  t: Messages;
}

/** The window that cites the selected passage. */
export function useCitation({ backend, bookId, format, onError, onClosed, t }: Options) {
  const [open, setOpen] = useState<{ passage: CitedPassage; draft: CitationDraft } | null>(null);
  /** A second request while the first is on its way opens nothing. */
  const asking = useRef(false);
  const cite = (selection: BookSelection) => {
    const passage = passageOf(format, selection);
    if (!passage || asking.current) return;
    asking.current = true;
    backend
      .getCitation(bookId, passage.from, passage.to, passage.printed)
      .then(
        (draft) => setOpen({ passage, draft }),
        onError,
      )
      .finally(() => (asking.current = false));
  };
  const close = () => {
    setOpen(null);
    onClosed();
  };
  const dialog = open && <CitationDialog backend={backend} bookId={bookId} isPdf={format === "pdf"} {...open} onClose={close} t={t} />;
  return { cite, dialog, open: open !== null };
}
