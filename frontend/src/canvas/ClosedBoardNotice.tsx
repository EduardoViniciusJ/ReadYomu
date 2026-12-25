import { useSyncExternalStore } from "react";
import type { Messages } from "../i18n";
import { closedBoards } from "./saver";

/** What became of the last changes of a board that is no longer on screen. It never takes the focus. */
export function ClosedBoardNotice({ t }: { t: Messages }) {
  const notice = useSyncExternalStore(closedBoards.subscribe, closedBoards.notice);
  if (!notice) return null;
  return (
    <aside
      aria-label={t.canvas}
      className="fixed bottom-4 left-4 z-40 flex w-80 animate-born flex-col gap-3 rounded-box border border-control bg-base-100 p-5 text-sm text-base-content"
    >
      <p role="alert">{notice === "waiting" ? t.canvasStillSaving : t.canvasUndone}</p>
      {notice === "refused" && (
        <button type="button" className="btn btn-ghost btn-sm self-end" onClick={closedBoards.dismiss}>
          {t.close}
        </button>
      )}
    </aside>
  );
}
