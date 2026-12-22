import { useCallback, useEffect, useRef, useState } from "react";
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
  /** Asks now. A new version also shows the notice; the error is for the caller. */
  checkNow: () => Promise<UpdateInfo | null>;
  /** Hides the notice until the app opens again. */
  dismiss: () => void;
}

/**
 * Asks once, when the app opens, if the user did not turn it off: `checkOnOpen`
 * is `undefined` until the choice is known. No internet or no new version:
 * nothing to show.
 */
export function useUpdate(backend: Updates, checkOnOpen: boolean | undefined): Update {
  const [state, setState] = useState<UpdateState>({ kind: "none" });
  const asked = useRef(false);

  useEffect(() => {
    if (checkOnOpen === undefined || asked.current) return;
    asked.current = true;
    if (!checkOnOpen) return;
    backend.checkUpdate().then(
      (info) => info && setState({ kind: "available", info }),
      () => {},
    );
  }, [backend, checkOnOpen]);

  const checkNow = useCallback(async () => {
    const info = await backend.checkUpdate();
    // A download in progress keeps its own notice.
    if (info) setState((now) => (now.kind === "installing" ? now : { kind: "available", info }));
    return info;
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
  return { state, install, checkNow, dismiss };
}
