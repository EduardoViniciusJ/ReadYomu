import { GlobeIcon, MoonIcon } from "lucide-react";
import { Choice } from "../Choice";
import type { UiLanguage, UiTheme } from "../contracts";
import { LANGUAGE_NAMES, type Messages } from "../i18n";

interface AppearanceProps {
  language: UiLanguage;
  theme: UiTheme;
  onLanguage: (language: UiLanguage) => void;
  onTheme: (theme: UiTheme) => void;
  t: Messages;
}

/** Language and theme, one row each: in the sidebar and on the settings screen. */
export function Appearance({ language, theme, onLanguage, onTheme, t }: AppearanceProps) {
  return (
    <>
      <Choice Icon={GlobeIcon} label={t.language} value={language} options={LANGUAGE_NAMES} onChoose={onLanguage} />
      <Choice Icon={MoonIcon} label={t.theme} value={theme} options={{ light: t.themeLight, dark: t.themeDark, blue: t.themeBlue, system: t.themeSystem }} onChoose={onTheme} />
    </>
  );
}
