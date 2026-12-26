import type { ReactNode } from "react";
import { version } from "../../package.json";
import type { UiLanguage, UiTheme, UpdateInfo, Updates } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
import { ExportIcon, InfoIcon } from "../library/icons";
import { PaletteIcon } from "../reader/icons";
import { Appearance } from "./Appearance";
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
      <div className="flex max-w-2xl flex-col gap-3.5">
        <section aria-labelledby="settings-appearance" className="tile flex flex-col gap-4">
          <h2 id="settings-appearance" className="flex items-center gap-2.5 text-base font-medium">
            <PaletteIcon />
            {t.appearance}
          </h2>
          <Appearance language={language} theme={theme} onLanguage={onLanguage} onTheme={onTheme} t={t} />
        </section>
        <section aria-labelledby="settings-export" className="tile flex flex-col items-start gap-4">
          <h2 id="settings-export" className="flex items-center gap-2.5 text-base font-medium">
            <ExportIcon />
            {t.exportNotes}
          </h2>
          <p className="text-sm text-muted-foreground">{t.exportHint}</p>
          <button type="button" className="btn btn-sm" onClick={onExportNotes}>
            <ExportIcon />
            {t.exportNotes}…
          </button>
        </section>
        <UpdatesSection backend={backend} checkOnOpen={checkOnOpen} onCheckOnOpen={onCheckOnOpen} checkNow={checkNow} t={t} />
        <section aria-labelledby="settings-about" className="tile flex flex-col gap-4">
          <h2 id="settings-about" className="flex items-center gap-2.5 text-base font-medium">
            <InfoIcon />
            {t.about}
          </h2>
          <p className="text-sm">
            ReadYomu <span className="text-muted-foreground">{t.appVersion} {version}</span>
          </p>
        </section>
      </div>
    </main>
  );
}
