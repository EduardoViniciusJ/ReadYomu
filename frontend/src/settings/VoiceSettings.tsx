import { useEffect, useMemo, useState } from "react";
import { NativeSelect } from "../components/ui/native-select";
import type { AppSnapshot, Backend, SpeechSettings, UiLanguage, VoiceGender } from "../contracts";
import type { Messages } from "../i18n";
import { RATES } from "../reader/speech/ReadAloudBar";
import { type SpeechEngine, systemSpeech } from "../reader/speech/types";
import { useSpeechSettings, withoutVoice, withVoice } from "../reader/speech/useSpeechSettings";
import { primaryLanguage, useVoices, voiceLabel, voicesFor } from "../reader/speech/voices";
import { SettingsCard, SettingsRow } from "./SettingsCard";

interface VoiceSettingsProps {
  backend: Pick<Backend, "setSpeechSettings" | "getVoiceGenders">;
  saved: SpeechSettings;
  save: (action: () => Promise<AppSnapshot>) => Promise<void>;
  language: UiLanguage;
  t: Messages;
  /** Tests inject a fake one. */
  engine?: SpeechEngine | null;
}

/** The speed, and one voice for each language that has voices on this computer. */
export function VoiceSettings({ backend, saved, save, language, t, engine }: VoiceSettingsProps) {
  const speech = useMemo(() => (engine === undefined ? systemSpeech() : engine), [engine]);
  const voices = useVoices(speech);
  const genders = useGenders(backend);
  const saving = useMemo(
    () => ({
      ...(backend as Backend),
      setSpeechSettings: (next: SpeechSettings) => {
        const reply = backend.setSpeechSettings(next);
        void save(() => reply);
        return reply;
      },
    }),
    [backend, save],
  );
  // The failure already shows at the top of the screen.
  const [settings, change] = useSpeechSettings(saving, saved, ignore);
  const names = new Intl.DisplayNames([language], { type: "language" });
  const languages = [...new Set(voices.map((voice) => primaryLanguage(voice.lang)).filter((tag) => tag !== null))]
    .map((tag) => ({ tag, name: names.of(tag) ?? tag }))
    .sort((a, b) => a.name.localeCompare(b.name, language));
  const rates = RATES.includes(settings.rate) ? RATES : [...RATES, settings.rate].sort((a, b) => a - b);

  return (
    <SettingsCard>
      <SettingsRow name={t.speed}>
        <NativeSelect
          className="w-48"
          aria-label={t.speed}
          value={settings.rate}
          onChange={(event) => change({ ...settings, rate: Number(event.target.value) })}
        >
          {rates.map((percent) => (
            <option key={percent} value={percent}>
              {(percent / 100).toLocaleString(language)}×
            </option>
          ))}
        </NativeSelect>
      </SettingsRow>
      {languages.length === 0 && <p className="py-3 text-muted-foreground">{t.noVoices}</p>}
      {languages.map(({ tag, name }) => (
        <SettingsRow key={tag} name={name}>
          <NativeSelect
            className="w-72 max-w-full"
            aria-label={`${t.voice}: ${name}`}
            value={voicesFor(voices, tag).find((voice) => voice.name === settings.voices[tag])?.name ?? ""}
            onChange={({ target: { value } }) => change(value ? withVoice(settings, tag, value) : withoutVoice(settings, tag))}
          >
            <option value="">{t.voiceAutomatic}</option>
            {voicesFor(voices, tag).map((voice) => (
              <option key={voice.name} value={voice.name}>
                {voiceLabel(voice, genders[voice.name], t)}
              </option>
            ))}
          </NativeSelect>
        </SettingsRow>
      ))}
    </SettingsCard>
  );
}

const ignore = () => {};

function useGenders(backend: Pick<Backend, "getVoiceGenders">): Record<string, VoiceGender> {
  const [genders, setGenders] = useState<Record<string, VoiceGender>>({});
  useEffect(() => {
    let gone = false;
    // Without them the list shows only the names.
    backend.getVoiceGenders().then((found) => !gone && setGenders(found), ignore);
    return () => {
      gone = true;
    };
  }, [backend]);
  return genders;
}
