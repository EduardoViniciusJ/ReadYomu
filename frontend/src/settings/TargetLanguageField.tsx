import { NativeSelect } from "../components/ui/native-select";
import type { AppSnapshot, UiLanguage } from "../contracts";
import type { Messages } from "../i18n";
import type { TranslationSettings, TranslationStore, TranslatorInfo } from "../translation/contracts";
import { SettingsCard } from "./SettingsCard";

interface TargetLanguageFieldProps {
  backend: Pick<TranslationStore, "setTranslationTarget">;
  saved: TranslationSettings;
  translators: TranslatorInfo[];
  /** Of the menus. */
  language: UiLanguage;
  save: (action: () => Promise<AppSnapshot>) => Promise<void>;
  t: Messages;
}

/** The language to translate to. Without a choice, it follows the menus. */
export function TargetLanguageField({ backend, saved, translators, language, save, t }: TargetLanguageFieldProps) {
  const names = new Intl.DisplayNames([language], { type: "language" });
  const nameOf = (tag: string) => names.of(tag) ?? tag;
  const offered = [...new Set(translators.flatMap(({ to }) => to))].sort((a, b) => nameOf(a).localeCompare(nameOf(b), language));
  const target = saved.target ?? language;
  const unsupported = saved.translator === "offline" && !target.startsWith("pt");

  return (
    <SettingsCard title={t.translationTarget}>
      <NativeSelect className="max-w-full" aria-label={t.translationTarget} value={saved.target ?? ""} onChange={(event) => void save(() => backend.setTranslationTarget(event.target.value || null))}>
        <option value="">{t.targetAsMenus.replace("{language}", nameOf(language))}</option>
        {offered.map((tag) => (
          <option key={tag} value={tag}>
            {nameOf(tag)}
          </option>
        ))}
      </NativeSelect>
      {unsupported && <p className="mt-2 text-xs text-muted-foreground">{t.targetOfflineOnlyPortuguese}</p>}
    </SettingsCard>
  );
}
