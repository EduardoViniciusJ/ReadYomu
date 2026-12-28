import { Volume2Icon } from "lucide-react";
import { VoiceSettings } from "../VoiceSettings";
import type { Section, SectionProps, SettingsGroup } from "../types";

function useGroups({ backend, snapshot, save, t }: SectionProps): SettingsGroup[] {
  return [
    {
      id: "voice",
      words: ["voice", "speed", "readAloud"],
      content: <VoiceSettings backend={backend} saved={snapshot.speech} save={save} language={snapshot.uiLanguage} t={t} />,
    },
  ];
}

export const VOICE: Section = { id: "voice", title: "voice", Icon: Volume2Icon, restore: "voice", useGroups };
