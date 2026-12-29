// Jumping between the highlights and from the marks of the bar.
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { Bookmark, BookNote, Highlight, HighlightColor } from "../../contracts";
import { placeOf } from "../annotations/NotesPanel";
import type { BookLocation, BookViewControls } from "../types";
import { type Cluster, clusterMarks, type Mark, type MarkSource, markSources } from "./marks";
import { counter, navigable, neighbor, onScreen } from "./order";

/** Marks closer than this part of the bar become one. */
const GAP = 0.008;

interface Options {
  highlights: Highlight[];
  notes: BookNote[];
  bookmarks: Bookmark[];
  location: BookLocation | null;
  controls: RefObject<BookViewControls | null>;
  /** The view can answer. */
  ready: boolean;
  /** Before every jump: what covers the book steps aside. */
  onLeave: () => void;
  /** Before the jump to the highlight of a mark, which the history of places does not see by itself. */
  onMark?: () => void;
}

export function useHighlightNav({ highlights, notes, bookmarks, location, controls, ready, onLeave, onMark }: Options) {
  const [color, setColor] = useState<HighlightColor | null>(null);
  const order = location?.visible.order;
  const list = useMemo(() => navigable(highlights, color, order), [highlights, color, order]);
  const current = useCurrent(list, location);

  /** Every jump goes through here. */
  const travel = (go: (view: BookViewControls) => void) => {
    const view = controls.current;
    if (!view) return;
    onLeave();
    go(view);
  };
  const jumpTo = (highlight: Highlight) => {
    travel((view) => {
      const place = placeOf(highlight);
      if (view.showHighlight) view.showHighlight(highlight);
      else if (place) view.goToPlace(place);
    });
    // After the move itself, which forgets the current one.
    current.set(highlight.id);
  };
  const jump = (direction: 1 | -1) => {
    const next = location && neighbor(list, current.id, location.visible.start, direction, order);
    if (next) jumpTo(next);
  };
  /** A jump from outside `[` and `]`, which leaves a place to come back to. */
  const goToHighlight = (highlight: Highlight) => {
    onMark?.();
    jumpTo(highlight);
  };
  const goToMark = ({ id, place }: Mark) => {
    const highlight = list.find((one) => one.id === id);
    if (highlight) return goToHighlight(highlight);
    travel((view) => view.goToPlace(place));
  };

  const sources = useMemo(() => markSources(highlights, notes, bookmarks, color), [highlights, notes, bookmarks, color]);
  const clusters = useClusters(sources, controls, ready, location?.page?.last ?? null, order);

  return {
    color,
    setColor,
    /** Whether the book has any highlight to jump to, of any color. */
    any: highlights.some(({ orphan }) => !orphan),
    counter: counter(list, current.id),
    jump,
    goToMark,
    goToHighlight,
    clusters,
    /** The user moved by hand: the next jump starts from where they are. */
    forget: () => current.set(null),
  };
}

/**
 * The highlight last jumped to, while it is on screen. The screen still shows the old place
 * right after the jump, so it is only dropped once it was seen there and left.
 */
function useCurrent(list: Highlight[], location: BookLocation | null) {
  const [id, setId] = useState<string | null>(null);
  const seen = useRef(false);
  useEffect(() => {
    const highlight = list.find((one) => one.id === id);
    if (!highlight || !location) return;
    if (onScreen(placeOf(highlight) ?? highlight, location.visible)) seen.current = true;
    else if (seen.current) setId(null);
  }, [id, list, location]);
  const set = (next: string | null) => {
    seen.current = false;
    setId(next);
  };
  return { id: list.some((one) => one.id === id) ? id : null, set };
}

/** The marks with their places in the bar; `pages` and `order` ask again once a PDF knows how many it has, or shows them in another way. */
function useClusters(sources: MarkSource[], controls: RefObject<BookViewControls | null>, ready: boolean, pages: string | null, order: BookLocation["visible"]["order"]): Cluster[] {
  const [marks, setMarks] = useState<Mark[]>([]);
  useEffect(() => {
    let gone = false;
    const view = controls.current;
    if (!ready || !view?.progressOf || sources.length === 0) return setMarks([]);
    view.progressOf(sources.map(({ place }) => place)).then(
      (found) => {
        if (gone) return;
        setMarks(sources.flatMap((source, at) => (typeof found[at] === "number" ? [{ ...source, progress: found[at] }] : [])));
      },
      // Without their places there are no marks; the book reads on.
      () => !gone && setMarks([]),
    );
    return () => {
      gone = true;
    };
  }, [sources, controls, ready, pages, order]);
  return useMemo(() => clusterMarks(marks, GAP), [marks]);
}
