import { InfoIcon, PaletteIcon, UploadIcon } from "lucide-react";
import type { ReactNode } from "react";
import { version } from "../../package.json";
import { Button } from "../components/ui/button";
import type { UiLanguage, UiTheme, UpdateInfo, Updates } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import { MemorySection } from "../memory/MemorySection";
import { Appearance } from "./Appearance";
import { SettingsCard, SettingsRow } from "./SettingsCard";
import { UpdatesSection } from "./UpdatesSection";

interface SettingsProps {
  backend: Pick<Updates, "updatesEnabled">;
  language: UiLanguage;
  theme: UiTheme;
  onLanguage: (language: UiLanguage) => void;
  onTheme: (theme: UiTheme) => void;
  checkOnOpen: boolean;
  onCheckOnOpen: (enabled: boolean) => void;
  checkNow: () => Promise<UpdateInfo | null>;
  /** Opens the choice of the books whose notes go to a folder. */
  onExportNotes: () => void;
  /** Error from outside this screen. */
  error: MessageKey | null;
  t: Messages;
  /** Opens the sidebar in a narrow window. */
  menu?: ReactNode;
}

/** The choices of the app, in sections one under the other. */
export function Settings({ backend, language, theme, onLanguage, onTheme, checkOnOpen, onCheckOnOpen, checkNow, onExportNotes, error, t, menu }: SettingsProps) {
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pt-6 pb-8">
      <div className="flex items-center gap-3">
        {menu}
        <h1 className="text-2xl font-semibold tracking-tight">{t.settings}</h1>
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {t[error]}
        </p>
      )}
      <div className="flex max-w-2xl flex-col gap-4">
        <SettingsCard id="settings-appearance" Icon={PaletteIcon} title={t.appearance}>
          <Appearance language={language} theme={theme} onLanguage={onLanguage} onTheme={onTheme} t={t} />
        </SettingsCard>
        <SettingsCard id="settings-export" Icon={UploadIcon} title={t.exportNotes}>
          <SettingsRow name={t.exportHint}>
            <Button onClick={onExportNotes}>
              <UploadIcon />
              {t.exportNotes}…
            </Button>
          </SettingsRow>
        </SettingsCard>
        <MemorySection t={t} />
        <UpdatesSection backend={backend} checkOnOpen={checkOnOpen} onCheckOnOpen={onCheckOnOpen} checkNow={checkNow} t={t} />
        <SettingsCard id="settings-about" Icon={InfoIcon} title={t.about}>
          <SettingsRow name="ReadYomu">
            <span className="text-muted-foreground">
              {t.appVersion} {version}
            </span>
          </SettingsRow>
        </SettingsCard>
      </div>
    </main>
  );
}
