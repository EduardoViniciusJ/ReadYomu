import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { errorKey } from "../errors";
import type { MessageKey } from "../i18n";
import type { DictionaryInfo, DictionaryStore } from "./contracts";

type Store = Pick<DictionaryStore, "listDictionaries" | "importDictionary" | "removeDictionary"> & { openExternalLink(url: string): Promise<void> };

interface Import {
  running: boolean;
  error: MessageKey | null;
  /** How many ended. */
  ended: number;
}

/** The import goes on while the reader looks at another screen, so it is not of this one. */
function importsOf(backend: Store) {
  let now: Import = { running: false, error: null, ended: 0 };
  const listeners = new Set<() => void>();
  const change = (next: Partial<Import>) => {
    now = { ...now, ...next };
    listeners.forEach((listener) => listener());
  };
  return {
    now: () => now,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    forget: () => change({ error: null }),
    start: async (from: string, to: string) => {
      if (now.running) return;
      change({ running: true, error: null });
      let error: MessageKey | null = null;
      try {
        await backend.importDictionary(from, to);
      } catch (reason) {
        error = errorKey(reason);
      }
      change({ running: false, error, ended: now.ended + 1 });
    },
  };
}

const known = new WeakMap<Store, ReturnType<typeof importsOf>>();

function importsFor(backend: Store) {
  const imports = known.get(backend) ?? importsOf(backend);
  known.set(backend, imports);
  return imports;
}

/** The dictionaries of this computer. Looks again when `changed` does: ours comes with the package. */
export function useDictionaries(backend: Store, changed: unknown) {
  const [dictionaries, setDictionaries] = useState<DictionaryInfo[]>([]);
  const imports = importsFor(backend);
  const { running, error: refused, ended } = useSyncExternalStore(imports.subscribe, imports.now);
  const [error, setError] = useState<MessageKey | null>(null);
  /** Only the answer of the latest look counts; none after the screen closed. */
  const latest = useRef(0);

  const look = useCallback(async () => {
    const asked = ++latest.current;
    try {
      const found = await backend.listDictionaries();
      if (asked === latest.current) setDictionaries(found);
    } catch (reason) {
      if (asked === latest.current) setError(errorKey(reason));
    }
  }, [backend]);

  useEffect(() => {
    void look();
    return () => {
      latest.current++;
    };
  }, [look, changed, ended]);

  return {
    dictionaries,
    importing: running,
    error: error ?? refused,
    openLink: (url: string) => {
      setError(null);
      backend.openExternalLink(url).catch((reason: unknown) => setError(errorKey(reason)));
    },
    add: (from: string, to: string) => {
      setError(null);
      return imports.start(from, to);
    },
    /** Rejects when the dictionary stays: who asked says why. */
    remove: async (id: string) => {
      setError(null);
      imports.forget();
      await backend.removeDictionary(id);
      await look();
    },
  };
}
