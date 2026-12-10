import { useCallback, useEffect, useState } from "react";
import type { AppSnapshot, Backend } from "./contracts";
import { errorKey } from "./errors";
import type { MessageKey } from "./i18n";

/** Follows the state owned by Rust: first read, change events and actions. */
export function useAppState(backend: Backend) {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  // Replies and events may arrive out of order: an older revision never wins.
  const apply = useCallback((next: AppSnapshot) => {
    setSnapshot((current) => (current && current.revision > next.revision ? current : next));
  }, []);

  useEffect(() => {
    let active = true;
    const receive = (next: AppSnapshot) => {
      if (active) apply(next);
    };
    const fail = (reason: unknown) => {
      if (active) setError(errorKey(reason));
    };

    const subscription = backend.subscribe(receive);
    // Listen before reading, so no change is lost in between.
    subscription
      .then(() => (active ? backend.getState().then(receive) : undefined))
      .catch(fail);

    return () => {
      active = false;
      subscription.then((unsubscribe) => unsubscribe()).catch(() => {});
    };
  }, [backend, apply]);

  const run = useCallback(
    async (action: () => Promise<AppSnapshot>) => {
      setError(null);
      try {
        apply(await action());
      } catch (reason) {
        setError(errorKey(reason));
      }
    },
    [apply],
  );

  return { snapshot, error, run };
}
