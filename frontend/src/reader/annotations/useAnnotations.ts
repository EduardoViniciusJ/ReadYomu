import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isRefused } from "../../errors";
import type { Backend, BookLocator, BookNote, Highlight, HighlightColor, HighlightPlace, NotePlace } from "../../contracts";

/** `changed`: nothing was undone, because it would lose a change of the user. Ask first. */
export type UndoAnswer = "undone" | "changed" | "failed";

/** The highlights and notes of the open book. Each change resolves to whether it was saved. */
export interface Annotations {
  highlights: Highlight[];
  notes: BookNote[];
  /** Both lists were answered, or failed, at least once. */
  listed: boolean;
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
  /** Undoes the last edit of the AI there. If it is no longer the last, nothing changes but the lists. */
  undoAiEdit(kind: "highlight" | "note", id: string, editId: number, confirmed: boolean): Promise<UndoAnswer>;
}

export function useAnnotations(backend: Backend, bookId: string, onError: (reason: unknown) => void): Annotations {
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [notes, setNotes] = useState<BookNote[]>([]);
  const [listed, setListed] = useState(false);

  /** Goes up with each change saved here: a list asked for before it is out of date. */
  const saves = useRef(0);
  /** Lists again. */
  const reload = useRef(() => {});
  /** The ids of what the AI edited: only Rust knows if a change of the user is over one of its edits. */
  const edited = useRef(new Set<string>());
  useEffect(() => {
    edited.current = new Set([...highlights, ...notes].filter((item) => item.aiEdit).map((item) => item.id));
  }, [highlights, notes]);

  useEffect(() => {
    let gone = false;
    let turn = 0;
    const list = async <T>(mine: number, ask: () => Promise<T>, show: (listed: T) => void) => {
      try {
        for (;;) {
          const before = saves.current;
          const listed = await ask();
          // A later request, or this one again, brings the change.
          if (gone || mine !== turn) return false;
          if (before === saves.current) {
            show(listed);
            return true;
          }
        }
      } catch (reason) {
        if (!gone) onError(reason);
        return !gone && mine === turn;
      }
    };
    const load = () => {
      turn++;
      const highlights = list(turn, () => backend.listHighlights(bookId), setHighlights);
      const notes = list(turn, () => backend.listNotes(bookId), setNotes);
      void Promise.all([highlights, notes]).then((done) => done.every(Boolean) && setListed(true));
    };
    reload.current = load;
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

  /** The screen changes only after the disk did. `failed` hears of an error. */
  const save = useCallback(
    async <T>(saving: Promise<T>, saved: (answer: T) => void, failed = onError) => {
      try {
        const answer = await saving;
        saves.current++;
        saved(answer);
        return true;
      } catch (reason) {
        failed(reason);
        return false;
      }
    },
    [onError],
  );

  const actions = useMemo(() => {
    const changeHighlight = (id: string, change: Partial<Highlight>) =>
      setHighlights((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)).sort(compare));
    const reloadIfEdited = (id: string) => {
      if (edited.current.has(id)) reload.current();
    };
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
      setColor: (id, color) =>
        save(backend.setHighlightColor(id, color), () => {
          changeHighlight(id, { color });
          reloadIfEdited(id);
        }),
      setHighlightNote: (id, text) => {
        const note = text.trim() ? text : null;
        return save(backend.setHighlightNote(id, note), () => {
          changeHighlight(id, { note });
          reloadIfEdited(id);
        });
      },
      removeHighlight: (id) => save(backend.deleteHighlight(id), () => setHighlights((current) => without(current, id))),
      moveHighlight: (id, place) => save(backend.moveHighlight(id, place), (moved) => changeHighlight(id, moved)),
      loseHighlight: (id) => save(backend.markHighlightOrphan(id), () => changeHighlight(id, { orphan: true })),
      addNote: (place, body) => save(backend.createNote(bookId, place, body), (added) => setNotes((current) => [...without(current, added.id), added])),
      editNote: (id, body) =>
        save(backend.editNote(id, body), () => {
          setNotes((current) => current.map((note) => (note.id === id ? { ...note, body } : note)));
          reloadIfEdited(id);
        }),
      removeNote: (id) => save(backend.deleteNote(id), () => setNotes((current) => without(current, id))),
      undoAiEdit: async (kind, id, editId, confirmed) => {
        let answer: UndoAnswer = "undone";
        const failed = (reason: unknown) => {
          // Not an error: the caller asks the user.
          if (isRefused(reason, "ai_edit_changed")) answer = "changed";
          else {
            answer = "failed";
            onError(reason);
          }
          reload.current();
        };
        if (kind === "note") await save(backend.undoNoteEdit(id, editId, confirmed), (note) => setNotes((current) => swap(current, note)), failed);
        else await save(backend.undoHighlightEdit(id, editId, confirmed), (highlight) => setHighlights((current) => swap(current, highlight)), failed);
        return answer;
      },
    } satisfies Omit<Annotations, "highlights" | "notes" | "listed">;
  }, [backend, bookId, save, onError]);

  return useMemo(() => ({ highlights, notes, listed, ...actions }), [highlights, notes, listed, actions]);
}

/** A list that came in the meantime may already have the one just added. */
const without = <T extends { id: string }>(list: T[], id: string) => list.filter((item) => item.id !== id);

/** The whole item, and not only what it has: after the last undo, `aiEdit` is not there. */
const swap = <T extends { id: string }>(list: T[], next: T) => list.map((item) => (item.id === next.id ? next : item));

const compare = (a: BookLocator, b: BookLocator) => a.segment - b.segment || a.offset - b.offset;
