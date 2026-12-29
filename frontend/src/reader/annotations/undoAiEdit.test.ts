import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiEdit, Backend, BookNote, Highlight } from "../../contracts";
import { sampleAnnotations } from "../../dev/sampleAnnotations";
import { sampleBackend } from "../../dev/sampleBackend";
import { useAnnotations } from "./useAnnotations";

afterEach(cleanup);

const times = { createdAt: 0, updatedAt: 0 };
const base = { segment: 1, offset: 4, chapter: null, page: null, source: "user", ...times } as const;
const note: BookNote = { ...base, id: "n1", anchor: { cfi: "epubcfi(/6/4)" }, body: "da IA" };
const highlight: Highlight = { ...base, id: "h1", anchor: { cfi: "epubcfi(/6/4)" }, quote: "Capitu", prefix: "", suffix: "", color: "blue", note: "da IA", orphan: false };
const edit = (more: Partial<AiEdit>): AiEdit => ({ id: 7, changedSince: false, ...more });

/** The hook over lists the test can change, as Rust does. */
async function open(highlights: Highlight[], notes: BookNote[], more: Partial<Backend> = {}) {
  const store = sampleAnnotations(highlights, notes);
  const backend: Backend = { ...sampleBackend(0), ...store, listNotes: vi.fn(store.listNotes), listHighlights: vi.fn(store.listHighlights), ...more };
  const onError = vi.fn();
  const { result } = renderHook(() => useAnnotations(backend, "b1", onError));
  await act(async () => {});
  return { backend, result, onError };
}

describe("undoing an edit of the AI in the lists", () => {
  it("shows the note as it was, with nothing left to undo", async () => {
    const { result } = await open([], [{ ...note, aiEdit: edit({ oldText: " minha\n" }) }, { ...note, id: "n2" }]);
    let answer = "";
    await act(async () => void (answer = await result.current.undoAiEdit("note", "n1", 7, false)));
    expect(answer).toBe("undone");
    expect(result.current.notes.map(({ body }) => body)).toEqual([" minha\n", "da IA"]);
    expect(result.current.notes[0]?.aiEdit).toBeUndefined();
  });

  it("drops the mark even when the answer just does not have it", async () => {
    // As Rust answers: no `aiEdit` at all, and not an empty one.
    const undoHighlightEdit = vi.fn(async () => ({ ...highlight, color: "yellow" as const, note: null }));
    const { result } = await open([{ ...highlight, aiEdit: edit({ oldText: null, oldColor: "yellow" }) }], [], { undoHighlightEdit });
    await act(async () => void (await result.current.undoAiEdit("highlight", "h1", 7, false)));
    expect(undoHighlightEdit).toHaveBeenCalledExactlyOnceWith("h1", 7, false);
    expect(result.current.highlights).toEqual([{ ...highlight, color: "yellow", note: null }]);
  });

  it("lists again, and says why, when the edit is no longer the last", async () => {
    const notes = [{ ...note, aiEdit: edit({ oldText: "minha" }) }];
    const { result, onError } = await open([], notes);
    notes[0] = { ...note, body: "da IA de novo", aiEdit: edit({ id: 8, oldText: "da IA" }) };
    let answer = "";
    await act(async () => void (answer = await result.current.undoAiEdit("note", "n1", 7, false)));
    expect(answer).toBe("failed");
    expect(onError).toHaveBeenCalledExactlyOnceWith({ code: "ai_edit_outdated" });
    expect(result.current.notes).toEqual(notes);
  });

  it("does not lose a change of the user when the list did not come after it", async () => {
    const notes = [{ ...note, aiEdit: edit({ oldText: "minha" }) }];
    const refused = vi.fn(async () => Promise.reject({ code: "ai_edit_changed" }));
    const { result, backend, onError } = await open([], notes, { undoNoteEdit: refused });
    const listNotes = backend.listNotes;
    backend.listNotes = async () => Promise.reject({ code: "database_error" });
    await act(async () => void (await result.current.editNote("n1", "mudei")));
    expect(result.current.notes[0]?.aiEdit?.changedSince).toBe(false);
    onError.mockClear();

    backend.listNotes = listNotes;
    notes[0] = { ...note, body: "mudei", aiEdit: edit({ oldText: "minha", changedSince: true }) };
    let answer = "";
    await act(async () => void (answer = await result.current.undoAiEdit("note", "n1", 7, false)));
    expect(refused).toHaveBeenCalledExactlyOnceWith("n1", 7, false);
    expect(answer).toBe("changed");
    // It is a question, and not an error; and the list is right again.
    expect(onError).not.toHaveBeenCalled();
    expect(result.current.notes).toEqual(notes);
  });

  // Only Rust compares the change with the edit: without this, the undo would not ask.
  it("lists again after the user changes what the AI edited", async () => {
    const highlights = [{ ...highlight, aiEdit: edit({ oldColor: "yellow" }) }];
    const notes = [{ ...note, aiEdit: edit({ oldText: "minha" }) }];
    const { result, backend } = await open(highlights, notes);
    const changed = (list: { aiEdit?: AiEdit }[]) => void (list[0] = { ...list[0], aiEdit: edit({ changedSince: true }) });
    const editNote = backend.editNote;
    backend.editNote = async (id, body) => {
      await editNote(id, body);
      changed(notes);
    };
    await act(async () => void (await result.current.editNote("n1", "mudei")));
    expect(result.current.notes[0]).toMatchObject({ body: "mudei", aiEdit: { changedSince: true } });

    const setHighlightColor = backend.setHighlightColor;
    backend.setHighlightColor = async (id, color) => {
      await setHighlightColor(id, color);
      changed(highlights);
    };
    await act(async () => void (await result.current.setColor("h1", "pink")));
    expect(result.current.highlights[0]).toMatchObject({ color: "pink", aiEdit: { changedSince: true } });
    const before = vi.mocked(backend.listHighlights).mock.calls.length;
    await act(async () => void (await result.current.setHighlightNote("h1", "mudei")));
    expect(vi.mocked(backend.listHighlights).mock.calls.length).toBe(before + 1);
  });

  it("does not list again after a change of what the AI never edited", async () => {
    const { result, backend } = await open([highlight], [note]);
    await act(async () => void (await result.current.editNote("n1", "mudei")));
    await act(async () => void (await result.current.setColor("h1", "pink")));
    expect(backend.listNotes).toHaveBeenCalledOnce();
    expect(backend.listHighlights).toHaveBeenCalledOnce();
  });
});
