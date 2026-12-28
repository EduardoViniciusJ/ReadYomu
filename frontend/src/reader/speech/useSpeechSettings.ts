import { useCallback, useMemo, useState } from "react";
import type { Backend, SpeechSettings } from "../../contracts";
import { inOrder } from "../position";

/** As many as Rust keeps. */
const MAX_VOICES = 24;
const MAX_VOICE_BYTES = 200;

/** The new speed or voice shows at once; the disk follows. */
export function useSpeechSettings(backend: Backend, saved: SpeechSettings, onError: (reason: unknown) => void) {
  const [settings, setSettings] = useState(saved);
  const save = useMemo(() => inOrder((next: SpeechSettings) => backend.setSpeechSettings(next)), [backend]);
  const change = useCallback(
    (next: SpeechSettings) => {
      setSettings(next);
      save(next).catch(onError);
    },
    [save, onError],
  );
  return [settings, change] as const;
}

/** The same settings, leaving `language` to the system's choice. */
export function withoutVoice(settings: SpeechSettings, language: string): SpeechSettings {
  return { ...settings, voices: Object.fromEntries(Object.entries(settings.voices).filter(([key]) => key !== language)) };
}

/** The same settings with `name` as the voice of `language`, the oldest one giving up its place. */
export function withVoice(settings: SpeechSettings, language: string, name: string): SpeechSettings {
  if (new TextEncoder().encode(name).length > MAX_VOICE_BYTES) return settings;
  const others = Object.entries(settings.voices).filter(([key]) => key !== language);
  return { ...settings, voices: Object.fromEntries([...others.slice(1 - MAX_VOICES), [language, name]]) };
}
