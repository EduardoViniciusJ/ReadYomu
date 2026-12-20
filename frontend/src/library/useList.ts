import { useCallback, useEffect, useState } from "react";
import { errorKey } from "../errors";
import type { MessageKey } from "../i18n";

/** A long import finishes many files in a row: one reading of the list serves several. */
const RELOAD_DELAY_MS = 200;

/** What `load`, always the same function, brings; `null` until then. Reads it again when `version` changes. */
export function useList<T>(load: () => Promise<T[]>, version: number) {
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [reloads, setReloads] = useState(0);
  const [shown, setShown] = useState(version);

  useEffect(() => {
    if (version === shown) return;
    const timer = setTimeout(() => setShown(version), RELOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [version, shown]);

  useEffect(() => {
    let active = true;
    load()
      .then((next) => {
        if (!active) return;
        setItems(next);
        setError(null);
      })
      .catch((reason: unknown) => {
        if (active) setError(errorKey(reason));
      });
    return () => {
      active = false;
    };
  }, [load, shown, reloads]);

  const reload = useCallback(() => setReloads((count) => count + 1), []);
  return { items, error, reload };
}
