import { DownloadIcon } from "lucide-react";
import { Button } from "../components/ui/button";
import { Progress } from "../components/ui/progress";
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
      className="fixed right-4 bottom-4 z-30 flex w-80 flex-col gap-3 animate-born rounded-lg border border-border bg-popover p-5 text-sm text-popover-foreground"
    >
      <p role="status">
        {t.updateAvailable} <strong>{state.info.version}</strong>
      </p>
      {busy && <Installing percent={state.percent} t={t} />}
      {state.kind === "failed" && (
        <p role="alert" className="text-destructive">
          {t[state.error]}
        </p>
      )}
      {!busy && (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={dismiss}>
            {t.updateLater}
          </Button>
          <Button variant="default" onClick={() => void install()}>
            <DownloadIcon />
            {state.kind === "failed" ? t.updateRetry : t.updateInstall}
          </Button>
        </div>
      )}
    </aside>
  );
}

function Installing({ percent, t }: { percent: number | null; t: Messages }) {
  const label = percent === 100 ? t.updateRestarting : t.updateDownloading;
  return (
    <div className="flex flex-col gap-1">
      <span aria-live="polite">{label}</span>
      {/* Without a value, the bar shows that it is working, not how much. */}
      <Progress className="w-full" aria-label={label} max={100} value={percent ?? undefined} />
    </div>
  );
}
