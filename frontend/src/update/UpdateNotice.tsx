import { DownloadIcon } from "lucide-react";
import type { Messages } from "../i18n";
import type { Update } from "./useUpdate";

/** A small card in a corner of the library. It never takes the focus. */
export function UpdateNotice({ update, t }: { update: Update; t: Messages }) {
  const { state, install, dismiss } = update;
  if (state.kind === "none") return null;
  const busy = state.kind === "installing";
  return (
    <aside
      aria-label={t.updateAvailable}
      className="fixed right-4 bottom-4 z-30 flex w-80 flex-col gap-3 animate-born rounded-lg border border-input bg-background p-5 text-sm text-foreground"
    >
      <p role="status">
        {t.updateAvailable} <strong>{state.info.version}</strong>
      </p>
      {busy && <Progress percent={state.percent} t={t} />}
      {state.kind === "failed" && (
        <p role="alert" className="text-destructive">
          {t[state.error]}
        </p>
      )}
      {!busy && (
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost btn-sm" onClick={dismiss}>
            {t.updateLater}
          </button>
          <button type="button" className="btn btn-neutral btn-sm" onClick={() => void install()}>
            <DownloadIcon />
            {state.kind === "failed" ? t.updateRetry : t.updateInstall}
          </button>
        </div>
      )}
    </aside>
  );
}

function Progress({ percent, t }: { percent: number | null; t: Messages }) {
  const label = percent === 100 ? t.updateRestarting : t.updateDownloading;
  return (
    <div className="flex flex-col gap-1">
      <span aria-live="polite">{label}</span>
      {/* Without a value, the bar shows that it is working, not how much. */}
      <progress className="progress progress-primary w-full" aria-label={label} max={100} value={percent ?? undefined} />
    </div>
  );
}
