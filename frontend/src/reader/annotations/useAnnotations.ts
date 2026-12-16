import { useCallback, useEffect, useMemo, useState } from "react";
import type { Backend, BookLocator, BookNote, Highlight, HighlightColor, HighlightPlace, NotePlace } from "../../contracts";

/** The highlights and notes of the open book. Each change resolves to whether it was saved. */
export interface Annotations {
  highlights: Highlight[];
  notes: BookNote[];
  highlight(place: HighlightPlace, color: HighlightColor, note: string | null): Promise<boolean>;
  setColor(id: string, color: HighlightColor): Promise<boolean>;
  /** An empty note takes it away. */
  setHighlightNote(id: string, note: string): Promise<boolean>;
  removeHighlight(id: string): Promise<boolean>;
  /** Its text was found in another place. */
  moveHighlight(id: string, place: HighlightPlace): Promise<boolean>;
  /** Its text was not found. The highlight and its note stay saved. */
  loseHighlight(id: string): Promise<boolean>;
  addNote(place: NotePlace, body: string): Promise<boolean>;
  editNote(id: string, body: string): Promise<boolean>;
  removeNote(id: string): Promise<boolean>;
}

export function useAnnotations(backend: Backend, bookId: string, onError: (reason: unknown) => void): Annotations {
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [notes, setNotes] = useState<BookNote[]>([]);

  useEffect(() => {
    let gone = false;
    const fail = (reason: unknown) => !gone && onError(reason);
    backend.listHighlights(bookId).then((listed) => !gone && setHighlights(listed), fail);
    backend.listNotes(bookId).then((listed) => !gone && setNotes(listed), fail);
    return () => {
      gone = true;
    };
  }, [backend, bookId, onError]);

  /** The screen changes only after the disk did. */
  const save = useCallback(
    async <T>(saving: Promise<T>, saved: (answer: T) => void) => {
      try {
        saved(await saving);
        return true;
      } catch (reason) {
        onError(reason);
        return false;
      }
    },
    [onError],
  );

  const actions = useMemo(() => {
    const changeHighlight = (id: string, change: Partial<Highlight>) =>
      setHighlights((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)).sort(compare));
    return {
      highlight: (place, color, note) =>
        save(backend.createHighlight(bookId, place, color, note), (added) => setHighlights((current) => [...current, added].sort(compare))),
      setColor: (id, color) => save(backend.setHighlightColor(id, color), () => changeHighlight(id, { color })),
      setHighlightNote: (id, text) => {
        const note = text.trim() ? text : null;
        return save(backend.setHighlightNote(id, note), () => changeHighlight(id, { note }));
      },
      removeHighlight: (id) => save(backend.deleteHighlight(id), () => setHighlights((current) => current.filter((item) => item.id !== id))),
      moveHighlight: (id, place) => save(backend.moveHighlight(id, place), (moved) => changeHighlight(id, moved)),
      loseHighlight: (id) => save(backend.markHighlightOrphan(id), () => changeHighlight(id, { orphan: true })),
      addNote: (place, body) => save(backend.createNote(bookId, place, body), (added) => setNotes((current) => [...current, added])),
      editNote: (id, body) =>
        save(backend.editNote(id, body), () => setNotes((current) => current.map((note) => (note.id === id ? { ...note, body } : note)))),
      removeNote: (id) => save(backend.deleteNote(id), () => setNotes((current) => current.filter((note) => note.id !== id))),
    } satisfies Omit<Annotations, "highlights" | "notes">;
  }, [backend, bookId, save]);

  return useMemo(() => ({ highlights, notes, ...actions }), [highlights, notes, actions]);
}

const compare = (a: BookLocator, b: BookLocator) => a.segment - b.segment || a.offset - b.offset;
