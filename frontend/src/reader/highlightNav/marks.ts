// The marks of the progress bar.
import type { Bookmark, BookNote, Highlight, HighlightColor } from "../../contracts";
import { placeOf } from "../annotations/NotesPanel";
import type { BookPlace } from "../types";
import { navigable } from "./order";

export interface MarkSource {
  id: string;
  kind: "highlight" | "note" | "bookmark";
  place: Omit<BookPlace, "quote">;
  /** Only of a highlight. */
  color?: HighlightColor;
}

/** A source once its place in the bar is known, from 0 to 1. */
export interface Mark extends MarkSource {
  progress: number;
}

/** Marks too close to be told apart; the first one is where a click goes. */
export interface Cluster {
  progress: number;
  marks: Mark[];
}

/** What gets a mark. The color filters the highlights only. */
export function markSources(highlights: Highlight[], notes: BookNote[], bookmarks: Bookmark[], color: HighlightColor | null): MarkSource[] {
  return [
    ...navigable(highlights, color).flatMap((highlight): MarkSource[] => {
      const place = placeOf(highlight);
      return place ? [{ id: highlight.id, kind: "highlight", color: highlight.color, place }] : [];
    }),
    // A note of the whole book has no place.
    ...notes.flatMap((note): MarkSource[] => {
      const place = placeOf(note);
      return place ? [{ id: note.id, kind: "note", place }] : [];
    }),
    ...bookmarks.map(({ id, segment, offset, cfi, x }): MarkSource => ({ id, kind: "bookmark", place: { segment, offset, cfi, ...(x !== undefined && { x }) } })),
  ];
}

/** In the order of the bar; `gap` is how far from the first of a cluster still belongs to it. */
export function clusterMarks(marks: Mark[], gap: number): Cluster[] {
  const clusters: Cluster[] = [];
  for (const mark of [...marks].sort((a, b) => a.progress - b.progress)) {
    const last = clusters.at(-1);
    if (last && mark.progress - last.progress <= gap) last.marks.push(mark);
    else clusters.push({ progress: mark.progress, marks: [mark] });
  }
  return clusters;
}
