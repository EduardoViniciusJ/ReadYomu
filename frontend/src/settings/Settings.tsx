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
    <main className="flex min-h-0 min-w-0 sky flex-1 flex-col gap-6 overflow-y-auto bg-size-[100%_5.25rem] bg-no-repeat px-6 pt-6 pb-8">
      <div className="flex items-center gap-3">
        {menu}
        <h1 className="text-3xl font-medium tracking-[-0.035em]">{t.settings}</h1>
      </div>
      {error && (
        <p role="alert" className="text-error">
          {t[error]}
        </p>
      )}
      <div className="flex max-w-2xl flex-col gap-3.5">
        <section aria-labelledby="settings-appearance" className="tile flex flex-col gap-4">
          <h2 id="settings-appearance" className="text-lg font-medium tracking-tight">
            {t.appearance}
          </h2>
          <Appearance language={language} theme={theme} onLanguage={onLanguage} onTheme={onTheme} t={t} />
        </section>
        <UpdatesSection backend={backend} checkOnOpen={checkOnOpen} onCheckOnOpen={onCheckOnOpen} checkNow={checkNow} t={t} />
        <section aria-labelledby="settings-about" className="tile flex flex-col gap-4">
          <h2 id="settings-about" className="text-lg font-medium tracking-tight">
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
