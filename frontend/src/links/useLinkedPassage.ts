// Takes the open book to the highlight or note a link points at.
import { useEffect, useRef } from "react";
import type { BookLinkTarget, BookNote, Highlight } from "../contracts";
import { placeOf } from "../reader/annotations/NotesPanel";
import type { BookPlace } from "../reader/types";

interface Options {
  linked: BookLinkTarget | null;
  /** The view can be moved. */
  opened: boolean;
  highlights: Highlight[];
  notes: BookNote[];
  /** The lists were loaded: what is not in them will not come. */
  listed: boolean;
  /** Jumps and blinks. */
  onHighlight: (highlight: Highlight) => void;
  onPlace: (place: Omit<BookPlace, "quote">) => void;
  onDone: () => void;
}

export function useLinkedPassage({ linked, opened, highlights, notes, listed, onHighlight, onPlace, onDone }: Options) {
  /** The last target dealt with, so a list loaded later does not move the book. */
  const finished = useRef<BookLinkTarget | null>(null);
  useEffect(() => {
    if (!linked || !opened || finished.current === linked) return;
    const highlight = highlights.find(({ id }) => id === linked.highlight);
    const note = notes.find(({ id }) => id === linked.note);
    const item = highlight ?? note;
    // The lists of the book may still be loading.
    if (!item && !listed) return;
    finished.current = linked;
    // A highlight whose text was not found, and a note, only have the place saved. A note
    // of the whole book has none: the book stays where it opened.
    if (highlight && !highlight.orphan) onHighlight(highlight);
    else if (item) {
      const place = placeOf(item);
      if (place) onPlace(place);
    }
    onDone();
    // The callbacks are new in every render; only what was asked moves the book.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked, opened, highlights, notes, listed]);

  return {
    /** The user moved in the book first: do not take them back. Not for the link's own jump. */
    giveUp: () => {
      if (!linked || finished.current === linked) return;
      finished.current = linked;
      onDone();
    },
  };
}
