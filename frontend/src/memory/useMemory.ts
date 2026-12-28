import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AiMemory, MemoryStore } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey } from "../i18n";

/** Time for the eyes to see that the requests changed, before a click counts. */
const SETTLE_MS = 700;

export interface Memory {
  /** Null until read. Always of the book on screen. */
  memory: AiMemory | null;
  error: MessageKey | null;
  /** Something is being saved, or the requests just changed: the buttons wait. */
  busy: boolean;
  reload: () => void;
  approve: (id: string) => void;
  remove: (id: string) => void;
  setUserOn: (on: boolean) => void;
  dismissNotice: () => void;
}

/** What the AI remembers of the open book and about the user, always as the disk has it. */
export function useMemory(backend: MemoryStore, bookId: string | null): Memory {
  const [read, setRead] = useState<{ bookId: string | null; memory: AiMemory } | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);
  /** Only the answer of the latest reading counts. */
  const latest = useRef(0);

  const load = useCallback(async () => {
    const asked = ++latest.current;
    try {
      const memory = await backend.getMemory(bookId);
      if (asked === latest.current) setRead({ bookId, memory });
    } catch {
      if (asked === latest.current) setError("memoryNotRead");
    }
  }, [backend, bookId]);

  /** Of the book on screen now: an action may end after the user opened another. */
  const loadNow = useRef(load);
  loadNow.current = load;

  const reload = useCallback(() => {
    setError(null);
    void load();
  }, [load]);

  useEffect(() => {
    reload();
    const subscription = backend.subscribeMemory(() => void load());
    // Without it, what the AI saves shows when the memory opens again.
    subscription.catch(() => {});
    return () => {
      latest.current++;
      subscription.then((unsubscribe) => unsubscribe()).catch(() => {});
    };
  }, [backend, load, reload]);

  const act = useCallback(
    async (action: () => Promise<void>) => {
      setSaving(true);
      setError(null);
      try {
        await action();
      } catch (reason) {
        // An item already gone is no news: the list, read again, shows it.
        if (!isGone(reason)) setError(errorKey(reason));
      }
      await loadNow.current();
      setSaving(false);
    },
    [],
  );

  // An answer about another book must never show in this one.
  const memory = read?.bookId === bookId ? read.memory : null;
  const settling = useSettling(memory?.pending.map(({ id }) => id).join() ?? "");
  const busy = saving || settling;
  return useMemo(
    () => ({
      memory,
      error,
      busy,
      reload,
      approve: (id) => void act(() => backend.approveUserMemory(id)),
      remove: (id) => void act(() => backend.deleteMemory(id)),
      setUserOn: (on) => void act(() => backend.setUserMemoryEnabled(on)),
      dismissNotice: () => void act(() => backend.dismissMemoryNotice()),
    }),
    [memory, error, busy, reload, act, backend],
  );
}

/**
 * True for a moment after `requests` changes: a new one takes the place of the one just
 * answered, and the second click of a double click must not accept it unread.
 */
function useSettling(requests: string): boolean {
  const [seen, setSeen] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSeen(requests), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [requests]);
  return requests !== "" && requests !== seen;
}

function isGone(reason: unknown): boolean {
  return typeof reason === "object" && reason !== null && "code" in reason && reason.code === "not_found";
}
