import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BookNote, Canvas, CanvasChanges, CanvasStore, Highlight } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey } from "../i18n";
import { type History, redo, startHistory, step, undo } from "./history";
import { mergeCanvas } from "./merge";
import { isFull, keepDeletedAsText, type Shown } from "./model";
import { canvasSaver, closedBoards } from "./saver";

export interface CanvasState {
  /** Null until it loads: nothing is saved before. */
  canvas: Canvas | null;
  /** What failed: reading the board, saving it, or a change that does not fit or was undone. */
  problem: { kind: "load" | "save" | "refused"; key: MessageKey } | null;
  /** `mark`: steps in a row with the same one are undone together. */
  change(next: (canvas: Canvas) => Canvas, mark?: string): void;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
}

/**
 * The board of a book. It loads the first time `open` is true and saves by itself, only what
 * changed: a moment after the last change, and at once when it closes or the window hides.
 */
export function useCanvas(backend: Pick<CanvasStore, "getCanvas" | "saveCanvas" | "subscribeCanvas">, bookId: string, open: boolean, highlights: Highlight[], notes: BookNote[]): CanvasState {
  const [history, setHistory] = useState<History<Canvas> | null>(null);
  const [problem, setProblem] = useState<CanvasState["problem"]>(null);
  const latest = useRef<History<Canvas> | null>(null);
  const saver = useRef<ReturnType<typeof canvasSaver> | null>(null);

  const seen = useRef<Shown>({ highlights: new Map(), notes: new Map() });
  const now = useMemo<Shown>(() => ({ highlights: byId(highlights), notes: byId(notes) }), [highlights, notes]);
  const settle = useRef((canvas: Canvas) => canvas);
  settle.current = (canvas) => keepDeletedAsText(canvas, now, seen.current);

  /** An undone step may bring back a card of something deleted since. */
  const show = useCallback((next: History<Canvas>) => {
    const settled = { ...next, now: settle.current(next.now) };
    latest.current = settled;
    setHistory(settled);
    saver.current?.push(settled.now);
  }, []);

  useEffect(() => {
    now.highlights.forEach((item, id) => seen.current.highlights.set(id, item));
    now.notes.forEach((item, id) => seen.current.notes.set(id, item));
    const current = latest.current;
    if (current && settle.current(current.now) !== current.now) show(current);
  }, [now, show]);

  // Closing the book, or changing it: save what is left and forget the board.
  useEffect(
    () => () => {
      saver.current?.close();
      saver.current = null;
      latest.current = null;
      setHistory(null);
    },
    [backend, bookId],
  );

  useEffect(() => {
    if (!open) return void saver.current?.flush();
    let gone = false;
    /** The AI changed the board while it was being read. */
    let missed = false;
    const load = () => backend.getCanvas(bookId);
    const subscription = backend.subscribeCanvas((changed) => {
      if (gone || changed !== bookId) return;
      missed = true;
      saver.current?.refresh();
    });
    // Without it the board still works: it shows what the AI did when it opens again.
    const listening = subscription.then(
      () => {},
      () => {},
    );
    const leave = () => {
      gone = true;
      void subscription.then(
        (stop) => stop(),
        () => {},
      );
    };
    if (latest.current) {
      // Nobody listened while it was closed.
      void listening.then(() => !gone && saver.current?.refresh());
      return leave;
    }
    setProblem(null);
    listening
      .then(() => closedBoards.saved(bookId))
      .then(load)
      .then(
        (loaded) => {
          if (gone) return;
          const disk = { load, save: (changes: CanvasChanges) => backend.saveCanvas(bookId, changes) };
          saver.current = canvasSaver(bookId, loaded, disk, {
            saved: () => setProblem((old) => (old?.kind === "save" ? null : old)),
            failed: (reason) => setProblem({ kind: "save", key: errorKey(reason) }),
            refused: (saved, dropped) => {
              setProblem({ kind: "refused", key: "canvasUndone" });
              const past = latest.current?.past.filter((canvas) => canvas !== saved && !dropped.has(canvas));
              show({ ...startHistory(saved), past: past ?? [] });
            },
            refreshed: (canvas, full) => {
              if (full) setProblem({ kind: "refused", key: "errorCanvasFull" });
              const current = latest.current;
              if (!current || canvas === current.now) return;
              // What may be done again gets it too: a redo must not take it out.
              const future = current.future.map((next) => mergeCanvas(current.now, next, canvas));
              // What the AI does in a row is one step to undo.
              show({ ...step(current, canvas, "ai"), future });
            },
          });
          show(startHistory(loaded));
          if (missed) saver.current.refresh();
        },
        (reason: unknown) => !gone && setProblem({ kind: "load", key: errorKey(reason) }),
      );
    return leave;
  }, [backend, bookId, open, show]);

  useEffect(() => {
    const hidden = () => document.visibilityState === "hidden" && void saver.current?.flush();
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  }, []);

  const actions = useMemo(() => {
    const move = (to: (history: History<Canvas>) => History<Canvas>) => latest.current && show(to(latest.current));
    return {
      change: (next: (canvas: Canvas) => Canvas, mark?: string) => {
        const current = latest.current;
        if (!current) return;
        const changed = next(current.now);
        if (changed === current.now) return;
        // Rust would refuse it, and every save after it.
        if (isFull(changed)) return setProblem({ kind: "refused", key: "errorCanvasFull" });
        setProblem((old) => (old?.kind === "refused" ? null : old));
        show(step(current, changed, mark));
      },
      undo: () => void move(undo),
      redo: () => void move(redo),
    };
  }, [show]);

  return {
    canvas: history?.now ?? null,
    problem,
    ...actions,
    canUndo: (history?.past.length ?? 0) > 0,
    canRedo: (history?.future.length ?? 0) > 0,
  };
}

const byId = <T extends { id: string }>(items: T[]) => new Map(items.map((item) => [item.id, item]));
