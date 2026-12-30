import { DownloadIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "../components/ui/button";
import { Progress } from "../components/ui/progress";
import type { UiLanguage } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import { ConfirmDialog } from "../library/ConfirmDialog";
import type { OfflinePackageInfo } from "../translation/contracts";
import { SettingsCard, SettingsRow } from "./SettingsCard";

interface OfflinePackageProps {
  packages: OfflinePackageInfo[];
  error: MessageKey | null;
  onDownload: (id: string) => Promise<void>;
  onCancel: () => Promise<void>;
  /** Rejects when the package stays. */
  onRemove: (id: string) => Promise<void>;
  language: UiLanguage;
  t: Messages;
}

/** The files the offline translator needs. */
export function OfflinePackage({ packages, error, onDownload, onCancel, onRemove, language, t }: OfflinePackageProps) {
  const [removing, setRemoving] = useState<string | null>(null);
  const megabytes = new Intl.NumberFormat(language, { style: "unit", unit: "megabyte", maximumFractionDigits: 0 });
  const remove = async (id: string) => {
    await onRemove(id);
    setRemoving(null);
  };
  const hint = ({ size, missing, installed, available }: OfflinePackageInfo) => {
    if (installed) return `${t.packageInstalled} · ${megabytes.format(size / 1e6)}`;
    if (available && missing < size) return t.packageMissing.replace("{size}", megabytes.format(Math.max(1, missing / 1e6)));
    return available ? megabytes.format(size / 1e6) : t.translatorUnavailable;
  };

  return (
    <SettingsCard title={t.offlinePackage}>
      {packages.map((one) => (
        <SettingsRow key={one.id} name={t.packageEnPt} hint={hint(one)}>
          {one.progress ? (
            <Downloading progress={one.progress} onCancel={onCancel} t={t} />
          ) : one.installed ? (
            <Button onClick={() => setRemoving(one.id)}>{t.packageRemove}</Button>
          ) : (
            <div className="flex items-center gap-2">
              {one.missing < one.size && <Button onClick={() => setRemoving(one.id)}>{t.packageRemove}</Button>}
              <Button disabled={!one.available} onClick={() => void onDownload(one.id)}>
                <DownloadIcon />
                {t.packageDownload}
              </Button>
            </div>
          )}
        </SettingsRow>
      ))}
      <p className="py-2.5 text-xs text-muted-foreground">{t.packageCredit}</p>
      {error && (
        <p role="alert" className="py-2.5 text-destructive">
          {t[error]}
        </p>
      )}
      {removing && (
        <ConfirmDialog
          title={t.packageRemoveTitle}
          name={t.packageEnPt}
          text={t.packageRemoveText}
          action={t.packageRemove}
          t={t}
          onConfirm={() => remove(removing)}
          onClose={() => setRemoving(null)}
        />
      )}
    </SettingsCard>
  );
}

interface DownloadingProps {
  progress: { done: number; total: number };
  onCancel: () => Promise<void>;
  t: Messages;
}

function Downloading({ progress: { done, total }, onCancel, t }: DownloadingProps) {
  return (
    <div className="flex items-center gap-3">
      <Progress className="w-32" aria-label={t.packageDownloading} max={total} value={done} />
      <span aria-hidden="true" className="w-9 text-right text-xs text-muted-foreground tabular-nums">
        {Math.floor((done / total) * 100)}%
      </span>
      <Button onClick={() => void onCancel()}>{t.cancel}</Button>
    </div>
  );
}
