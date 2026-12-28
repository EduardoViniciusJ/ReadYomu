import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Backend, BookLocator, BookNote, Highlight, HighlightColor, HighlightPlace, NotePlace } from "../../contracts";

/** The highlights and notes of the open book. Each change resolves to whether it was saved. */
export interface Annotations {
  highlights: Highlight[];
  notes: BookNote[];
  highlight(place: HighlightPlace, color: HighlightColor, note: string | null): Promise<boolean>;
  /** The same, for whoever needs it: null when it was not saved. */
  add(place: HighlightPlace, color: HighlightColor): Promise<Highlight | null>;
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

  /** Goes up with each change saved here: a list asked for before it is out of date. */
  const saves = useRef(0);

  useEffect(() => {
    let gone = false;
    let turn = 0;
    const list = async <T>(mine: number, ask: () => Promise<T>, show: (listed: T) => void) => {
      try {
        for (;;) {
          const before = saves.current;
          const listed = await ask();
          // A later request, or this one again, brings the change.
          if (gone || mine !== turn) return;
          if (before === saves.current) return show(listed);
        }
      } catch (reason) {
        if (!gone) onError(reason);
      }
    };
    const load = () => {
      turn++;
      void list(turn, () => backend.listHighlights(bookId), setHighlights);
      void list(turn, () => backend.listNotes(bookId), setNotes);
    };
    load();
    const subscription = backend.subscribeAnnotations((changed) => {
      if (changed === bookId && !gone) load();
    });
    // Without it, what the AI writes shows when the book opens again.
    subscription.catch(() => {});
    return () => {
      gone = true;
      subscription.then((unsubscribe) => unsubscribe()).catch(() => {});
    };
  }, [backend, bookId, onError]);

  /** The screen changes only after the disk did. */
  const save = useCallback(
    async <T>(saving: Promise<T>, saved: (answer: T) => void) => {
      try {
        const answer = await saving;
        saves.current++;
        saved(answer);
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
    const create = async (place: HighlightPlace, color: HighlightColor, note: string | null) => {
      let created: Highlight | null = null;
      await save(backend.createHighlight(bookId, place, color, note), (added) => {
        created = added;
        setHighlights((current) => [...without(current, added.id), added].sort(compare));
      });
      return created;
    };
    return {
      highlight: async (place, color, note) => (await create(place, color, note)) !== null,
      add: (place, color) => create(place, color, null),
      setColor: (id, color) => save(backend.setHighlightColor(id, color), () => changeHighlight(id, { color })),
      setHighlightNote: (id, text) => {
        const note = text.trim() ? text : null;
        return save(backend.setHighlightNote(id, note), () => changeHighlight(id, { note }));
      },
      removeHighlight: (id) => save(backend.deleteHighlight(id), () => setHighlights((current) => without(current, id))),
      moveHighlight: (id, place) => save(backend.moveHighlight(id, place), (moved) => changeHighlight(id, moved)),
      loseHighlight: (id) => save(backend.markHighlightOrphan(id), () => changeHighlight(id, { orphan: true })),
      addNote: (place, body) => save(backend.createNote(bookId, place, body), (added) => setNotes((current) => [...without(current, added.id), added])),
      editNote: (id, body) =>
        save(backend.editNote(id, body), () => setNotes((current) => current.map((note) => (note.id === id ? { ...note, body } : note)))),
      removeNote: (id) => save(backend.deleteNote(id), () => setNotes((current) => without(current, id))),
    } satisfies Omit<Annotations, "highlights" | "notes">;
  }, [backend, bookId, save]);

  return useMemo(() => ({ highlights, notes, ...actions }), [highlights, notes, actions]);
}

/** A list that came in the meantime may already have the one just added. */
const without = <T extends { id: string }>(list: T[], id: string) => list.filter((item) => item.id !== id);

const compare = (a: BookLocator, b: BookLocator) => a.segment - b.segment || a.offset - b.offset;
