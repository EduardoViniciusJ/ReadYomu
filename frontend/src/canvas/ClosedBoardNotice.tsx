import { useSyncExternalStore } from "react";
import { Button } from "../components/ui/button";
import type { Messages } from "../i18n";
import { closedBoards } from "./saver";

/** What became of the last changes of a board that is no longer on screen. It never takes the focus. In the corner of `MemoryCenter`. */
export function ClosedBoardNotice({ t }: { t: Messages }) {
  const notice = useSyncExternalStore(closedBoards.subscribe, closedBoards.notice);
  if (!notice) return null;
  return (
    <aside
      aria-label={t.canvas}
      className="flex w-full shrink-0 animate-born flex-col gap-3 rounded-lg border border-border bg-popover p-5 text-sm text-popover-foreground"
    >
      <p role="alert">{notice === "waiting" ? t.canvasStillSaving : t.canvasUndone}</p>
      {notice === "refused" && (
        <Button variant="ghost" className="self-end" onClick={closedBoards.dismiss}>
          {t.close}
        </Button>
      )}
    </aside>
  );
}
