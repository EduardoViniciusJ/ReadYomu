import { vi } from "vitest";
import type { SpeechEngine } from "./types";

export const voice = (name: string, lang: string, extra: Partial<SpeechSynthesisVoice> = {}) =>
  ({ name, lang, localService: true, default: false, voiceURI: name, ...extra }) as SpeechSynthesisVoice;

export interface Said {
  text: string;
  voice?: SpeechSynthesisVoice;
  rate?: number;
  onboundary?: (event: { charIndex: number }) => void;
  onend?: () => void;
  onerror?: () => void;
}

/** Voices that say nothing: the test ends each sentence by hand. */
export function fakeSpeech(voices = [voice("Ann", "en-US", { default: true }), voice("Bia", "pt-BR"), voice("Cloud", "en-US", { localService: false })]) {
  const said: Said[] = [];
  const synth = {
    getVoices: vi.fn(() => voices),
    speak: vi.fn((utterance: SpeechSynthesisUtterance) => void said.push(utterance as unknown as Said)),
    cancel: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  const engine: SpeechEngine = { synth, createUtterance: (text) => ({ text }) as SpeechSynthesisUtterance };
  const last = () => {
    const found = said.at(-1);
    if (!found) throw new Error("nothing said");
    return found;
  };
  return { engine, synth, said, last };
}
