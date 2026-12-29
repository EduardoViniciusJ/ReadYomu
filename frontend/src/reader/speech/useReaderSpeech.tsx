import { useEffect, useState } from "react";
import type { Backend, SpeechSettings, UiLanguage } from "../../contracts";
import type { Messages } from "../../i18n";
import { ReadAloudBar } from "./ReadAloudBar";
import type { SpeechEngine, SpeechSource } from "./types";
import { type useBookLanguage, useVoiceGenders } from "./useBookLanguage";
import { useReadAloud } from "./useReadAloud";
import { useSayOnce } from "./useSayOnce";
import { useSpeechSettings, withVoice } from "./useSpeechSettings";
import { chosenVoice, primaryLanguage, useVoices, voicesFor } from "./voices";

interface Options {
  backend: Backend;
  engine: SpeechEngine | null;
  saved: SpeechSettings;
  /** The language of the book, with the correction of the user. */
  book: ReturnType<typeof useBookLanguage>;
  /** The book's, as its file says. */
  bookLanguage: string | null;
  language: UiLanguage;
  source: () => SpeechSource | undefined;
  onError: (reason: unknown) => void;
  t: Messages;
}

/** Everything about reading aloud that the reader frame needs: the button, the bar and when to pause. */
export function useReaderSpeech({ backend, engine, saved, book, bookLanguage, language, source, onError, t }: Options) {
  const [open, setOpen] = useState(false);
  const [settings, change] = useSpeechSettings(backend, saved, onError);
  const spoken = book.language;
  const installed = useVoices(engine);
  const voices = voicesFor(installed, spoken);
  const key = spoken ?? "und";
  const voice = chosenVoice(voices, settings.voices[key], bookLanguage);
  const genders = useVoiceGenders(backend);
  const reading = useReadAloud(engine, source, { voice, rate: settings.rate });
  const missing = voices.length > 0 ? null : missingVoice(t, language, spoken);
  const words = useSayOnce(engine, installed, settings, bookLanguage, reading.hold);
  /** How to say a text in a language, and why it cannot be said. */
  const speak = { ...words, missing: (tag: string | null) => missingVoice(t, language, primaryLanguage(tag)) };

  // Asked to play before the language was known: starts when it is.
  const [waiting, setWaiting] = useState(false);
  const play = () => (book.pending ? setWaiting(true) : reading.play());
  useEffect(() => {
    if (!waiting || book.pending) return;
    setWaiting(false);
    if (!missing) reading.play();
  }, [waiting, book.pending, missing, reading.play]);

  const close = () => {
    setWaiting(false);
    reading.stop();
    setOpen(false);
  };
  const toggle = () => {
    if (open) return close();
    setOpen(true);
    if (book.pending || !missing) play();
  };
  const bar = open && (
    <ReadAloudBar
      status={reading.status}
      rate={settings.rate}
      voices={voices}
      voice={voice?.name ?? null}
      genders={genders}
      languages={languageChoices(installed, spoken, language)}
      spoken={spoken}
      missing={missing}
      notice={reading.problem && t[reading.problem]}
      onPlay={play}
      onPause={reading.pause}
      onStop={reading.stop}
      onRate={(rate) => change({ ...settings, rate })}
      onVoice={(name) => change(withVoice(settings, key, name))}
      onLanguage={book.choose}
      onClose={close}
      t={t}
    />
  );
  /** Open and not reading: it waits for the user, or has something to say. */
  const waits = open && (reading.status !== "playing" || missing !== null || reading.problem !== null);
  return { open, waits, missing, toggle, close, bar, moved: reading.moved, speak };
}

/** How to get a voice for the book, in the words of the interface. */
function missingVoice(t: Messages, ui: UiLanguage, language: string | null): string {
  const name = language && new Intl.DisplayNames([ui], { type: "language" }).of(language);
  return name ? t.voiceMissing.replace("{language}", name) : t.voiceMissingAny;
}

/** The languages with a voice on this computer and the one in use, by their names. */
function languageChoices(voices: SpeechSynthesisVoice[], spoken: string | null, ui: UiLanguage) {
  const tags = new Set([...voices.map((voice) => primaryLanguage(voice.lang)), spoken]);
  const names = new Intl.DisplayNames([ui], { type: "language" });
  return [...tags].flatMap((tag) => (tag ? [{ tag, name: names.of(tag) ?? tag }] : [])).sort((a, b) => a.name.localeCompare(b.name, ui));
}
