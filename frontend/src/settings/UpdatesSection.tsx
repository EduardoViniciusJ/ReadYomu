import { RefreshCwIcon, SearchIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { version } from "../../package.json";
import { Button } from "../components/ui/button";
import { Switch } from "../components/ui/switch";
import type { UpdateInfo, Updates } from "../contracts";
import { errorKey } from "../errors";
import type { Messages } from "../i18n";
import { SettingsCard, SettingsRow } from "./SettingsCard";

interface UpdatesSectionProps {
  backend: Pick<Updates, "updatesEnabled">;
  /** Ask for a new version when the app opens. */
  checkOnOpen: boolean;
  onCheckOnOpen: (enabled: boolean) => void;
  checkNow: () => Promise<UpdateInfo | null>;
  t: Messages;
}

type Result = "none" | UpdateInfo | { error: keyof Messages };

/** Whether the build updates at all; `null` while it is not known. */
function useUpdatesEnabled(backend: UpdatesSectionProps["backend"]): boolean | null {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    let gone = false;
    // Not knowing is the same as off: the button stays disabled.
    backend.updatesEnabled().then(
      (on) => !gone && setEnabled(on),
      () => !gone && setEnabled(false),
    );
    return () => {
      gone = true;
    };
  }, [backend]);
  return enabled;
}

export function UpdatesSection({ backend, checkOnOpen, onCheckOnOpen, checkNow, t }: UpdatesSectionProps) {
  const enabled = useUpdatesEnabled(backend);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const search = async () => {
    setChecking(true);
    setResult(null);
    try {
      setResult((await checkNow()) ?? "none");
    } catch (reason) {
      setResult({ error: errorKey(reason) });
    } finally {
      setChecking(false);
    }
  };

  return (
    <SettingsCard id="settings-updates" Icon={RefreshCwIcon} title={t.updates}>
      <label className="flex min-h-13 cursor-pointer items-center justify-between gap-4 py-2.5">
        {t.checkOnOpen}
        <Switch checked={checkOnOpen} onChange={(event) => onCheckOnOpen(event.target.checked)} />
      </label>
      <SettingsRow
        name={
          <>
            {t.currentVersion} <strong>{version}</strong>
          </>
        }
        hint={enabled === false ? t.updatesOff : undefined}
      >
        <Outcome result={result} checking={checking} t={t} />
        <Button disabled={!enabled || checking} onClick={() => void search()}>
          <SearchIcon />
          {t.checkNow}
        </Button>
      </SettingsRow>
    </SettingsCard>
  );
}

function Outcome({ result, checking, t }: { result: Result | null; checking: boolean; t: Messages }) {
  if (checking) return <p role="status" className="text-sm text-muted-foreground">{t.checking}</p>;
  if (result === null) return null;
  if (result === "none") return <p role="status" className="text-sm">{t.upToDate}</p>;
  if ("error" in result) return <p role="alert" className="text-sm text-destructive">{t[result.error]}</p>;
  return (
    <p role="status" className="text-sm">
      {t.updateAvailable} <strong>{result.version}</strong>
    </p>
  );
}
