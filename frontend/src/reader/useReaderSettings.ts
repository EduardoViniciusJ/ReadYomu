import { useCallback, useMemo, useState } from "react";
import type { Backend, ReadingSettings } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey } from "../i18n";
import { inOrder } from "./position";

/** The page changes at once; the disk follows. Only the last failure matters, so a new change clears it. */
export function useReaderSettings(backend: Backend, saved: ReadingSettings) {
  const [settings, setSettings] = useState(saved);
  const [settingsError, setSettingsError] = useState<MessageKey | null>(null);
  const save = useMemo(
    () => inOrder((next: ReadingSettings) => backend.setReadingSettings(next)),
    [backend],
  );
  const changeSettings = useCallback(
    (next: ReadingSettings) => {
      setSettings(next);
      setSettingsError(null);
      save(next).catch((reason: unknown) => setSettingsError(errorKey(reason)));
    },
    [save],
  );
  return { settings, changeSettings, settingsError };
}
