import { useCallback, useEffect, useRef, useState } from "react";
import { errorKey } from "../errors";
import type { MessageKey } from "../i18n";
import type { OfflinePackageInfo, TranslationStore, TranslatorInfo } from "./contracts";

type Store = Pick<
  TranslationStore,
  "listTranslators" | "listOfflinePackages" | "downloadOfflinePackage" | "cancelOfflineDownload" | "removeOfflinePackage" | "subscribeOfflineDownload"
>;

/** The translators and the packages, as they are now, also during a download. */
export function useTranslators(backend: Store) {
  const [translators, setTranslators] = useState<TranslatorInfo[]>([]);
  const [packages, setPackages] = useState<OfflinePackageInfo[]>([]);
  const [error, setError] = useState<MessageKey | null>(null);
  /** Only the answer of the latest look counts; none after the screen closed. */
  const latest = useRef(0);

  const look = useCallback(async () => {
    const asked = ++latest.current;
    try {
      const [who, what] = await Promise.all([backend.listTranslators(), backend.listOfflinePackages()]);
      if (asked !== latest.current) return;
      setTranslators(who);
      setPackages(what);
    } catch (reason) {
      if (asked === latest.current) setError(errorKey(reason));
    }
  }, [backend]);

  useEffect(() => {
    let gone = false;
    let stop: (() => void) | undefined;
    const listening = backend.subscribeOfflineDownload(({ id, done, total, stage, code }) => {
      if (gone) return;
      if (stage === "downloading") {
        setPackages((known) => known.map((one) => (one.id === id ? { ...one, progress: { done, total } } : one)));
        return;
      }
      if (stage === "failed") setError(errorKey({ code }));
      void look();
    });
    listening.then(
      (unsubscribe) => {
        if (gone) unsubscribe();
        else stop = unsubscribe;
      },
      (reason: unknown) => !gone && setError(errorKey(reason)),
    );
    void look();
    return () => {
      gone = true;
      latest.current++;
      stop?.();
    };
  }, [backend, look]);

  const run = async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(errorKey(reason));
    }
  };

  return {
    translators,
    packages,
    error,
    download: (id: string) => run(() => backend.downloadOfflinePackage(id)),
    cancel: () => run(() => backend.cancelOfflineDownload()),
    /** Rejects when the package stays: who asked says why. */
    remove: async (id: string) => {
      setError(null);
      await backend.removeOfflinePackage(id);
      await look();
    },
  };
}
