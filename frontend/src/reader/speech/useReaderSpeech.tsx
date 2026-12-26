import { useState } from "react";
import type { Backend, SpeechSettings, UiLanguage } from "../../contracts";
import type { Messages } from "../../i18n";
import { ReadAloudBar } from "./ReadAloudBar";
import type { SpeechEngine, SpeechSource } from "./types";
import { useReadAloud } from "./useReadAloud";
import { useSpeechSettings, withVoice } from "./useSpeechSettings";
import { chosenVoice, primaryLanguage, useVoices, voicesFor } from "./voices";

interface Options {
  backend: Backend;
  engine: SpeechEngine | null;
  saved: SpeechSettings;
  /** The book's, as its file says. */
  bookLanguage: string | null;
  language: UiLanguage;
  source: () => SpeechSource | undefined;
  onError: (reason: unknown) => void;
  t: Messages;
}

/** Everything about reading aloud that the reader frame needs: the button, the bar and when to pause. */
export function useReaderSpeech({ backend, engine, saved, bookLanguage, language, source, onError, t }: Options) {
  const [open, setOpen] = useState(false);
  const [settings, change] = useSpeechSettings(backend, saved, onError);
  const spoken = primaryLanguage(bookLanguage);
  const voices = voicesFor(useVoices(engine), spoken);
  const key = spoken ?? "und";
  const voice = chosenVoice(voices, settings.voices[key]);
  const reading = useReadAloud(engine, source, { voice, rate: settings.rate });
  const missing = voices.length > 0 ? null : missingVoice(t, language, spoken);

  const close = () => {
    reading.stop();
    setOpen(false);
  };
  const toggle = () => {
    if (open) return close();
    setOpen(true);
    if (!missing) reading.play();
  };
  const bar = open && (
    <ReadAloudBar
      status={reading.status}
      rate={settings.rate}
      voices={voices}
      voice={voice?.name ?? null}
      missing={missing}
      notice={reading.problem && t[reading.problem]}
      onPlay={reading.play}
      onPause={reading.pause}
      onStop={reading.stop}
      onRate={(rate) => change({ ...settings, rate })}
      onVoice={(name) => change(withVoice(settings, key, name))}
      onClose={close}
      t={t}
    />
  );
  return { open, missing, toggle, close, bar, moved: reading.moved };
}

/** How to get a voice for the book, in the words of the interface. */
function missingVoice(t: Messages, ui: UiLanguage, language: string | null): string {
  const name = language && new Intl.DisplayNames([ui], { type: "language" }).of(language);
  return name ? t.voiceMissing.replace("{language}", name) : t.voiceMissingAny;
}
