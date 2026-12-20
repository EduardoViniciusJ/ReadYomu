// Development only, part of sampleBackend.ts: highlights and notes in memory.
import type { AnnotationStore, BookNote, Highlight } from "../contracts";

/** `highlights` and `notes` are the saved ones, for every book. */
export function sampleAnnotations(highlights: Highlight[] = [], notes: BookNote[] = []): AnnotationStore {
  const times = () => ({ createdAt: Date.now(), updatedAt: Date.now() });
  const change = <T extends { id: string }>(list: T[], id: string, next: Partial<T>): T => {
    const at = list.findIndex((item) => item.id === id);
    const old = list[at];
    if (!old) throw { code: "not_found" };
    return (list[at] = { ...old, ...next });
  };
  const remove = (list: { id: string }[], id: string) => {
    const at = list.findIndex((item) => item.id === id);
    if (at < 0) throw { code: "not_found" };
    list.splice(at, 1);
  };
  return {
    listHighlights: async () => [...highlights],
    createHighlight: async (_bookId, place, color, note) => {
      const added = { ...place, color, note, id: crypto.randomUUID(), orphan: false, ...times() };
      highlights.push(added);
      return added;
    },
    setHighlightColor: async (id, color) => void change(highlights, id, { color }),
    setHighlightNote: async (id, note) => void change(highlights, id, { note }),
    moveHighlight: async (id, place) => change(highlights, id, { ...place, orphan: false }),
    markHighlightOrphan: async (id) => void change(highlights, id, { orphan: true }),
    deleteHighlight: async (id) => remove(highlights, id),
    listNotes: async () => [...notes],
    createNote: async (_bookId, place, body) => {
      const at = place ?? { segment: null, offset: null, anchor: null };
      const added: BookNote = { ...at, body, source: "user", id: crypto.randomUUID(), ...times() };
      notes.push(added);
      return added;
    },
    editNote: async (id, body) => void change(notes, id, { body }),
    deleteNote: async (id) => remove(notes, id),
  };
}
