import { lazy, Suspense } from "react";
import type { BoardProps } from "./Board";
import type { CanvasState } from "./useCanvas";

/** The drawing library loads only when a board opens. */
const Board = lazy(() => import("./Board"));

/** The board, or why it is not there yet. */
export function CanvasPane({ state, t, children, ...board }: Omit<BoardProps, "state"> & { state: CanvasState }) {
  const { canvas, problem } = state;
  const waiting = (
    <>
      <div className="flex min-h-12 shrink-0 items-center justify-end gap-1 border-b border-border bg-card px-2 py-1.5">{children}</div>
      {!problem && <p className="p-6 text-sm text-muted-foreground">{t.loadingCanvas}</p>}
    </>
  );
  return (
    <>
      {problem && (
        <p role="alert" className="shrink-0 px-4 py-2 text-sm text-destructive">
          {problem.kind === "save" && `${t.canvasNotSaved} `}
          {t[problem.key]}
        </p>
      )}
      <Suspense fallback={waiting}>
        {canvas ? (
          <Board {...board} state={{ ...state, canvas }} t={t}>
            {children}
          </Board>
        ) : (
          waiting
        )}
      </Suspense>
    </>
  );
}
