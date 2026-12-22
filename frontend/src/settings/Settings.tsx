import type { ReactNode } from "react";
import { version } from "../../package.json";
import type { UiLanguage, UiTheme, UpdateInfo, Updates } from "../contracts";
import type { MessageKey, Messages } from "../i18n";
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
  /** Error from outside this screen. */
  error: MessageKey | null;
  t: Messages;
  /** Opens the sidebar in a narrow window. */
  menu?: ReactNode;
}

/** The choices of the app, in sections one under the other. */
export function Settings({ backend, language, theme, onLanguage, onTheme, checkOnOpen, onCheckOnOpen, checkNow, error, t, menu }: SettingsProps) {
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-8 overflow-y-auto p-6">
      <div className="flex items-center gap-3">
        {menu}
        <h1 className="text-2xl font-semibold tracking-tight">{t.settings}</h1>
      </div>
      {error && (
        <p role="alert" className="text-error">
          {t[error]}
        </p>
      )}
      <div className="flex max-w-xl flex-col gap-8">
        <section aria-labelledby="settings-appearance" className="flex flex-col gap-3">
          <h2 id="settings-appearance" className="text-lg font-semibold">
            {t.appearance}
          </h2>
          <Appearance language={language} theme={theme} onLanguage={onLanguage} onTheme={onTheme} t={t} />
        </section>
        <UpdatesSection backend={backend} checkOnOpen={checkOnOpen} onCheckOnOpen={onCheckOnOpen} checkNow={checkNow} t={t} />
        <section aria-labelledby="settings-about" className="flex flex-col gap-3">
          <h2 id="settings-about" className="text-lg font-semibold">
            {t.about}
          </h2>
          <p className="text-sm">
            ReadYomu <span className="text-muted">{t.appVersion} {version}</span>
          </p>
        </section>
      </div>
    </main>
  );
}
