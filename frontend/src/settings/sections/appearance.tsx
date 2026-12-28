import { PaletteIcon } from "lucide-react";
import { NativeSelect } from "../../components/ui/native-select";
import type { UiTheme } from "../../contracts";
import { SettingsCard, SettingsRow } from "../SettingsCard";
import type { Section, SectionProps, SettingsGroup } from "../types";

/** The sizes Rust accepts. */
const UI_SCALES = [90, 100, 110, 125, 150];

function useGroups({ backend, snapshot, save, t }: SectionProps): SettingsGroup[] {
  return [
    {
      id: "theme",
      words: ["appearance", "theme", "themeReadYomu", "themeLight", "themeDark", "themeBlue", "themeSystem"],
      content: (
        <SettingsCard>
          <SettingsRow name={t.theme}>
            <NativeSelect
              className="w-48"
              aria-label={t.theme}
              value={snapshot.uiTheme}
              onChange={(event) => void save(() => backend.setUiTheme(event.target.value as UiTheme))}
            >
              <option value="readyomu">{t.themeReadYomu}</option>
              <option value="light">{t.themeLight}</option>
              <option value="dark">{t.themeDark}</option>
              <option value="blue">{t.themeBlue}</option>
              <option value="system">{t.themeSystem}</option>
            </NativeSelect>
          </SettingsRow>
        </SettingsCard>
      ),
    },
    {
      id: "size",
      words: ["interfaceSize", "interfaceSizeHint"],
      content: (
        <SettingsCard>
          <SettingsRow name={t.interfaceSize} hint={t.interfaceSizeHint}>
            <NativeSelect
              className="w-48"
              aria-label={t.interfaceSize}
              value={snapshot.uiScale}
              onChange={(event) => void save(() => backend.setUiScale(Number(event.target.value)))}
            >
              {UI_SCALES.map((percent) => (
                <option key={percent} value={percent}>
                  {percent}%
                </option>
              ))}
            </NativeSelect>
          </SettingsRow>
        </SettingsCard>
      ),
    },
  ];
}

export const APPEARANCE: Section = { id: "appearance", title: "appearance", Icon: PaletteIcon, restore: "appearance", useGroups };
