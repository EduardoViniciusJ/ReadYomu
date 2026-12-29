import { LanguagesIcon } from "lucide-react";
import { useTranslators } from "../../translation/useTranslators";
import { useDictionaries } from "../../translation/useDictionaries";
import { DictionarySettings } from "../DictionarySettings";
import { OfflinePackage } from "../OfflinePackage";
import { TargetLanguageField } from "../TargetLanguageField";
import { TranslatorChoice } from "../TranslatorChoice";
import type { Section, SectionProps, SettingsGroup } from "../types";

function useGroups({ backend, snapshot, save, t }: SectionProps): SettingsGroup[] {
  const { translators, packages, error, download, cancel, remove } = useTranslators(backend);
  const missing = packages.map((one) => one.missing).join();
  const { dictionaries, importing, error: dictionaryError, add, remove: removeDictionary, openLink } = useDictionaries(backend, missing);
  return [
    {
      id: "translator",
      words: ["translator", "translatorOffline", "translatorGoogle", "translatorBing"],
      content: <TranslatorChoice backend={backend} saved={snapshot.translation} translators={translators} save={save} t={t} />,
    },
    {
      id: "target-language",
      words: ["translationTarget"],
      content: <TargetLanguageField backend={backend} saved={snapshot.translation} translators={translators} language={snapshot.uiLanguage} save={save} t={t} />,
    },
    {
      id: "offline-package",
      words: ["offlinePackage", "packageEnPt", "packageDownload"],
      content: (
        <OfflinePackage
          packages={packages}
          error={error}
          onDownload={download}
          onCancel={cancel}
          onRemove={remove}
          language={snapshot.uiLanguage}
          t={t}
        />
      ),
    },
    {
      id: "dictionaries",
      words: ["dictionaries", "dictionaryImport", "dictionaryImportHint"],
      content: (
        <DictionarySettings
          backend={backend}
          dictionaries={dictionaries}
          off={snapshot.dictionariesOff}
          packed={packages.some((one) => one.dictionary)}
          importing={importing}
          error={dictionaryError}
          save={save}
          onImport={add}
          onRemove={removeDictionary}
          onOpenLink={openLink}
          language={snapshot.uiLanguage}
          t={t}
        />
      ),
    },
  ];
}

export const TRANSLATION: Section = { id: "translation", title: "translation", Icon: LanguagesIcon, restore: "translation", useGroups };
