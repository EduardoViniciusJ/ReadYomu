import { Trash2Icon } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Modal, type ModalHandle } from "../commands/Modal";
import { Button } from "../components/ui/button";
import { Switch } from "../components/ui/switch";
import type { MemoryItem } from "../contracts";
import type { Messages } from "../i18n";
import { MemoryOrigin, MemoryRequest } from "./MemoryRequest";
import type { Memory } from "./useMemory";

interface MemoryDialogProps {
  memory: Memory;
  /** A book is open: its memory shows too. */
  inBook: boolean;
  onClose: () => void;
  t: Messages;
}

/** Everything the AI remembers here, to see and delete, and the switch of what is about the user. */
export function MemoryDialog({ memory: { memory, error, busy, ...actions }, inBook, onClose, t }: MemoryDialogProps) {
  const modal = useRef<ModalHandle>(null);
  const list = { busy, onDelete: actions.remove, t };
  return (
    <Modal ref={modal} label={t.memory} onClose={onClose} className="max-w-lg text-sm">
      <div className="flex min-h-0 flex-col gap-5 p-6">
        <header className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold tracking-tight">
            {t.memory}
          </h2>
          <p className="text-muted-foreground">{t.memoryHint}</p>
        </header>
        {error && (
          <p role="alert" className="text-destructive">
            {t[error]}
          </p>
        )}
        {memory && (
          <div className="flex min-h-0 flex-col gap-6 overflow-y-auto">
            {inBook && (
              <section aria-labelledby="memory-book" className="flex flex-col gap-2">
                <h3 id="memory-book" className="font-semibold">
                  {t.memoryOfBook}
                </h3>
                <Items items={memory.book} empty={t.memoryOfBookEmpty} {...list} />
              </section>
            )}
            <section aria-labelledby="memory-user" className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-4 pr-1">
                <h3 id="memory-user" className="font-semibold">
                  {t.memoryOfUser}
                </h3>
                <Switch
                  aria-label={t.memoryOfUserSwitch}
                  checked={memory.userOn}
                  disabled={busy}
                  onChange={(event) => actions.setUserOn(event.target.checked)}
                />
              </div>
              <p className="text-xs text-muted-foreground">{t.memoryOfUserHint}</p>
              {memory.pending.length > 0 && (
                <div role="group" aria-label={t.memoryWaiting} className="flex flex-col gap-4 rounded-md border border-border p-3">
                  <h4 className="font-medium">{t.memoryWaiting}</h4>
                  {memory.pending.map((item) => (
                    <MemoryRequest key={item.id} item={item} busy={busy} onKeep={actions.approve} onDiscard={actions.remove} t={t} />
                  ))}
                </div>
              )}
              <Items items={memory.user} empty={t.memoryOfUserEmpty} more={(item) => <MemoryOrigin item={item} t={t} />} {...list} />
            </section>
          </div>
        )}
        <Button data-autofocus className="self-end" onClick={() => modal.current?.close()}>
          {t.close}
        </Button>
      </div>
    </Modal>
  );
}

interface ItemsProps<T> {
  items: T[];
  empty: string;
  /** What goes under the text. */
  more?: (item: T) => ReactNode;
  busy: boolean;
  onDelete: (id: string) => void;
  t: Messages;
}

/** Deleting cannot be undone, so it asks once, in the place of the button. */
function Items<T extends MemoryItem>({ items, empty, more, busy, onDelete, t }: ItemsProps<T>) {
  const [asking, setAsking] = useState<string | null>(null);
  if (items.length === 0) return <p className="text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {items.map((item) => (
        <li key={item.id} className="flex flex-wrap items-center justify-end gap-2 py-2 pr-2 pl-3">
          <div className="min-w-0 flex-1 basis-48">
            <p className="break-words" dir="auto">
              {item.text}
            </p>
            {more?.(item)}
          </div>
          {asking === item.id ? (
            <div role="group" aria-label={t.memoryDeleteSure} className="flex items-center gap-1">
              <span className="text-xs">{t.memoryDeleteSure}</span>
              <Button variant="ghost" size="xs" autoFocus onClick={() => setAsking(null)}>
                {t.cancel}
              </Button>
              <Button variant="destructive" size="xs" disabled={busy} onClick={() => onDelete(item.id)}>
                {t.delete}
              </Button>
            </div>
          ) : (
            <Button variant="ghost" size="icon-xs" aria-label={`${t.delete}: ${item.text}`} title={t.delete} onClick={() => setAsking(item.id)}>
              <Trash2Icon />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
