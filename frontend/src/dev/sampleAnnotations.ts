// Development only, part of sampleBackend.ts: highlights and notes in memory.
import type { AiEdit, AnnotationStore, BookNote, Highlight } from "../contracts";

/** `highlights` and `notes` are the saved ones, for every book. */
export function sampleAnnotations(highlights: Highlight[] = [], notes: BookNote[] = []): AnnotationStore {
  const times = () => ({ createdAt: Date.now(), updatedAt: Date.now() });
  // Rust knows the chapter and the page; here the page is the segment, as in a PDF.
  const where = (segment: number | null) => ({ chapter: null, page: segment === null ? null : segment + 1 });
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
  /** The edit to undo in one of the list, if it still is the last. */
  const lastEdit = (list: { id: string; aiEdit?: AiEdit }[], id: string, editId: number, confirmed: boolean): AiEdit => {
    const edit = list.find((item) => item.id === id)?.aiEdit;
    if (edit?.id !== editId) throw { code: "ai_edit_outdated" };
    if (edit.changedSince && !confirmed) throw { code: "ai_edit_changed" };
    return edit;
  };
  return {
    listHighlights: async () => [...highlights],
    createHighlight: async (_bookId, place, color, note) => {
      const added: Highlight = { ...place, color, note, id: crypto.randomUUID(), orphan: false, source: "user", ...where(place.segment), ...times() };
      highlights.push(added);
      return added;
    },
    setHighlightColor: async (id, color) => void change(highlights, id, { color }),
    setHighlightNote: async (id, note) => void change(highlights, id, { note }),
    moveHighlight: async (id, place) => change(highlights, id, { ...place, orphan: false, ...where(place.segment) }),
    markHighlightOrphan: async (id) => void change(highlights, id, { orphan: true }),
    deleteHighlight: async (id) => remove(highlights, id),
    listNotes: async () => [...notes],
    createNote: async (_bookId, place, body) => {
      const at = place ?? { segment: null, offset: null, anchor: null };
      const added: BookNote = { ...at, body, source: "user", id: crypto.randomUUID(), ...where(at.segment), ...times() };
      notes.push(added);
      return added;
    },
    editNote: async (id, body) => void change(notes, id, { body }),
    deleteNote: async (id) => remove(notes, id),
    undoNoteEdit: async (id, editId, confirmed) => {
      const { oldText } = lastEdit(notes, id, editId, confirmed);
      return change(notes, id, { aiEdit: undefined, ...(oldText && { body: oldText }) });
    },
    undoHighlightEdit: async (id, editId, confirmed) => {
      const { oldText, oldColor } = lastEdit(highlights, id, editId, confirmed);
      return change(highlights, id, { aiEdit: undefined, ...(oldText !== undefined && { note: oldText }), ...(oldColor && { color: oldColor }) });
    },
    // The real one asks where to save; here nothing is written.
    exportNotesMarkdown: async () => true,
    exportNotesFolder: async (bookIds) => ({ written: bookIds.length, empty: 0, edited: [], failed: [] }),
    subscribeAnnotations: async () => () => {},
  };
}
