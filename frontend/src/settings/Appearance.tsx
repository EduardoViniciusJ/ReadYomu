import { Choice } from "../Choice";
import type { UiLanguage, UiTheme } from "../contracts";
import { LANGUAGE_NAMES, type Messages } from "../i18n";
import { GlobeIcon, ThemeIcon } from "../library/icons";

interface AppearanceProps {
  language: UiLanguage;
  theme: UiTheme;
  onLanguage: (language: UiLanguage) => void;
  onTheme: (theme: UiTheme) => void;
  t: Messages;
}

/** Language and theme: in the sidebar and on the settings screen. */
export function Appearance({ language, theme, onLanguage, onTheme, t }: AppearanceProps) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <Choice Icon={GlobeIcon} label={t.language} value={language} options={LANGUAGE_NAMES} onChoose={onLanguage} />
      <Choice Icon={ThemeIcon} label={t.theme} value={theme} options={{ dark: t.themeDark, light: t.themeLight }} onChoose={onTheme} />
    </div>
  );
}
