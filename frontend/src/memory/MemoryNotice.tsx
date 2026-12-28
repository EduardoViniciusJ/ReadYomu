import { Button } from "../components/ui/button";
import type { Messages } from "../i18n";
import { MemoryRequest } from "./MemoryRequest";
import type { Memory } from "./useMemory";

interface MemoryNoticeProps {
  memory: Memory;
  /** Ids of the requests not to show. */
  later: string[];
  onLater: (ids: string[]) => void;
  onSee: () => void;
  t: Messages;
}

/**
 * A small card in a corner: the first time the AI saves something, and each time it asks
 * to remember something about the user. It never takes the focus.
 */
export function MemoryNotice({ memory: { memory, error, busy, ...actions }, later, onLater, onSee, t }: MemoryNoticeProps) {
  if (!memory) return null;
  // With the memory off, accepting would change nothing now.
  const asked = memory.userOn ? memory.pending.filter(({ id }) => !later.includes(id)) : [];
  const request = asked[0];
  if (!memory.noticeDue && !request) return null;
  return (
    <aside
      aria-label={t.memory}
      className="fixed bottom-14 left-4 z-30 flex w-80 animate-born flex-col gap-4 rounded-lg border border-border bg-popover p-5 text-sm text-popover-foreground"
    >
      {memory.noticeDue && (
        <div className="flex flex-col gap-3">
          <p role="status">{t.memoryNotice}</p>
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                actions.dismissNotice();
                onSee();
              }}
            >
              {t.memorySee}
            </Button>
            <Button disabled={busy} onClick={actions.dismissNotice}>
              {t.memoryNoticeOk}
            </Button>
          </div>
        </div>
      )}
      {request && (
        <div className="flex flex-col gap-3">
          <p role="status" className="font-medium">
            {t.memoryAsks}
            {asked.length > 1 && ` (1/${asked.length})`}
          </p>
          <MemoryRequest key={request.id} item={request} busy={busy} onKeep={actions.approve} onDiscard={actions.remove} t={t}>
            <Button variant="ghost" className="mr-auto" onClick={() => onLater(asked.map(({ id }) => id))}>
              {t.memoryLater}
            </Button>
          </MemoryRequest>
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {t[error]}
        </p>
      )}
    </aside>
  );
}
