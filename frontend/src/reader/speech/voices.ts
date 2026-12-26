import { useEffect, useState } from "react";
import type { SpeechEngine } from "./types";

/** Only voices that work without internet. The list may arrive after the page. */
export function useVoices(engine: SpeechEngine | null): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!engine) return;
    const update = () => setVoices(engine.synth.getVoices().filter((voice) => voice.localService));
    update();
    engine.synth.addEventListener("voiceschanged", update);
    return () => engine.synth.removeEventListener("voiceschanged", update);
  }, [engine]);
  return voices;
}

/** `en` of `en-US`, `eng` or `en_GB`; null when the tag says nothing. */
export function primaryLanguage(tag: string | null): string | null {
  if (!tag) return null;
  try {
    const { language } = new Intl.Locale(tag.trim().replaceAll("_", "-"));
    return /^[a-z]{2,3}$/.test(language) && language !== "und" ? language : null;
  } catch {
    return null;
  }
}

/** The voices that speak the book's language; all of them when it is unknown. */
export function voicesFor(voices: SpeechSynthesisVoice[], language: string | null): SpeechSynthesisVoice[] {
  return language ? voices.filter((voice) => primaryLanguage(voice.lang) === language) : voices;
}

export function chosenVoice(voices: SpeechSynthesisVoice[], saved: string | undefined): SpeechSynthesisVoice | null {
  return voices.find((voice) => voice.name === saved) ?? voices.find((voice) => voice.default) ?? voices[0] ?? null;
}
