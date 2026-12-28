import { useCallback, useMemo, useState } from "react";
import type { Backend, ComfortSettings } from "../../contracts";
import { errorKey } from "../../errors";
import type { MessageKey } from "../../i18n";
import { inOrder } from "../position";

/** As the reading settings: the screen changes at once and the disk follows. */
export function useComfort(backend: Backend, saved: ComfortSettings) {
  const [comfort, setComfort] = useState(saved);
  const [comfortError, setComfortError] = useState<MessageKey | null>(null);
  const save = useMemo(() => inOrder((next: ComfortSettings) => backend.setComfortSettings(next)), [backend]);
  const changeComfort = useCallback(
    (next: ComfortSettings) => {
      setComfort(next);
      setComfortError(null);
      save(next).catch((reason: unknown) => setComfortError(errorKey(reason)));
    },
    [save],
  );
  return { comfort, changeComfort, comfortError };
}
