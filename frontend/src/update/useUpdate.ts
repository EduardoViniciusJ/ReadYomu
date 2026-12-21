import { useCallback, useEffect, useState } from "react";
import type { Updates, UpdateInfo } from "../contracts";
import { errorKey } from "../errors";
import type { MessageKey } from "../i18n";

export type UpdateState =
  | { kind: "none" }
  | { kind: "available"; info: UpdateInfo }
  /** `percent` is `null` while the size is unknown; 100 means restarting. */
  | { kind: "installing"; info: UpdateInfo; percent: number | null }
  | { kind: "failed"; info: UpdateInfo; error: MessageKey };

export interface Update {
  state: UpdateState;
  install: () => Promise<void>;
  /** Hides the notice until the app opens again. */
  dismiss: () => void;
}

/** Asks once, when the app opens. No internet or no new version: nothing to show. */
export function useUpdate(backend: Updates): Update {
  const [state, setState] = useState<UpdateState>({ kind: "none" });

  useEffect(() => {
    let current = true;
    backend.checkUpdate().then(
      (info) => current && info && setState({ kind: "available", info }),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [backend]);

  const install = useCallback(async () => {
    if (state.kind !== "available" && state.kind !== "failed") return;
    const { info } = state;
    setState({ kind: "installing", info, percent: null });
    const stop = await backend.subscribeUpdateProgress((percent) => setState({ kind: "installing", info, percent }));
    try {
      // On success the app restarts, so there is nothing after this.
      await backend.installUpdate();
    } catch (error) {
      setState({ kind: "failed", info, error: errorKey(error) });
    } finally {
      stop();
    }
  }, [backend, state]);

  const dismiss = useCallback(() => setState({ kind: "none" }), []);
  return { state, install, dismiss };
}
