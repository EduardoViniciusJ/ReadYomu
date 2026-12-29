import { LanguagesIcon } from "lucide-react";
import { useTranslators } from "../../translation/useTranslators";
import { OfflinePackage } from "../OfflinePackage";
import { TranslatorChoice } from "../TranslatorChoice";
import type { Section, SectionProps, SettingsGroup } from "../types";

function useGroups({ backend, snapshot, save, t }: SectionProps): SettingsGroup[] {
  const { translators, packages, error, download, cancel, remove } = useTranslators(backend);
  return [
    {
      id: "translator",
      words: ["translator", "translatorOffline", "translatorGoogle", "translatorBing"],
      content: <TranslatorChoice backend={backend} saved={snapshot.translation} translators={translators} save={save} t={t} />,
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
  ];
}

export const TRANSLATION: Section = { id: "translation", title: "translation", Icon: LanguagesIcon, restore: "translation", useGroups };
