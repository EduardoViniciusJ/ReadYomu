import { useEffect, useState } from "react";
import type { VoiceGender } from "../../contracts";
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

export function chosenVoice(
  voices: SpeechSynthesisVoice[],
  saved: string | undefined,
  /** The tag the book's file declares, for its region (`en-GB`). */
  declared: string | null = null,
): SpeechSynthesisVoice | null {
  const accent = regionTag(declared);
  const sameAccent = accent ? voices.filter((voice) => regionTag(voice.lang) === accent) : [];
  return voices.find((voice) => voice.name === saved) ?? systemChoice(sameAccent) ?? systemChoice(voices);
}

/** `en-gb` of `en_GB`; null without a region. */
function regionTag(tag: string | null): string | null {
  const full = tag?.trim().replaceAll("_", "-").toLowerCase();
  return full?.includes("-") ? full : null;
}

function systemChoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  return voices.find((voice) => voice.default) ?? voices[0] ?? null;
}

/** The name and accent of a voice and, when the system says it, its gender. */
export function voiceLabel(voice: SpeechSynthesisVoice, gender: VoiceGender | undefined, words: Record<VoiceGender, string>): string {
  const label = `${voice.name} (${voice.lang})`;
  return gender ? `${label} · ${words[gender]}` : label;
}
