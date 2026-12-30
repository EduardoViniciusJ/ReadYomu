import { useEffect, useRef } from "react";
import type { SpeechSettings } from "../../contracts";
import type { SpeechEngine } from "./types";
import { chosenVoice, primaryLanguage, voicesFor } from "./voices";

/**
 * Says a word or a sentence once, in the voice chosen for its language. `hold` quiets
 * the reading of the book first.
 */
export function useSayOnce(engine: SpeechEngine | null, installed: SpeechSynthesisVoice[], saved: SpeechSettings, declared: string | null, hold: () => void) {
  /** Kept while it is said: some engines drop the events of a collected one. */
  const said = useRef<SpeechSynthesisUtterance | null>(null);
  // The engine goes on talking after the reader is gone.
  useEffect(() => () => void (said.current && engine?.synth.cancel()), [engine]);

  const voiceOf = (tag: string | null) => {
    const language = primaryLanguage(tag);
    return engine && language ? chosenVoice(voicesFor(installed, language), saved.voices[language], declared) : null;
  };
  const say = (text: string, language: string | null) => {
    const voice = voiceOf(language);
    if (!engine || !voice) return;
    hold();
    engine.synth.cancel();
    engine.synth.resume();
    const utterance = engine.createUtterance(text);
    // Over by itself: there is nothing left to stop.
    utterance.onend = () => void (said.current === utterance && (said.current = null));
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = saved.rate / 100;
    said.current = utterance;
    engine.synth.speak(utterance);
  };
  const stop = () => {
    if (said.current) engine?.synth.cancel();
    said.current = null;
  };
  return { canSay: (language: string | null) => voiceOf(language) !== null, say, stop };
}
