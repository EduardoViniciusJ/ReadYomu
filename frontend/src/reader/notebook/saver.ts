import { inOrder } from "../position";

/**
 * Saves the text once typing pauses for `delayMs`; `flush` saves what is pending now.
 * A text that failed to save stays pending, unless a newer one was already sent.
 */
export function notebookSaver(save: (body: string) => Promise<unknown>, onError: (reason: unknown) => void, delayMs: number) {
  const saveInOrder = inOrder(save);
  let pending: string | null = null;
  let sent = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    if (pending === null) return;
    const body = pending;
    const turn = ++sent;
    pending = null;
    saveInOrder(body).catch((reason: unknown) => {
      if (turn === sent) pending ??= body;
      onError(reason);
    });
  };
  return {
    push(body: string) {
      pending = body;
      clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    flush,
  };
}
