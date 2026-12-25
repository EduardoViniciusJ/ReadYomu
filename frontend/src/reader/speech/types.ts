/** One sentence to say, and what the view does while it is said. */
export interface SpokenSentence {
  text: string;
  /** Marks it on the page and brings it into view. */
  show(): void;
  /** The word at `index` of `text` is being said: turns the page if it is not there. */
  follow(index: number): void;
}

/** A way through the book from one point on. */
export interface SpeechCursor {
  /** Null at the end of the book. */
  next(): Promise<SpokenSentence | null>;
  /** Removes the mark. */
  clear(): void;
}

/** What a view offers to be read aloud. */
export interface SpeechSource {
  /** Starts at the selection or, without one, at what is on screen. */
  open(): SpeechCursor;
}

/** The voices of the system. Tests inject a fake one. */
export interface SpeechEngine {
  synth: Pick<SpeechSynthesis, "getVoices" | "speak" | "cancel" | "pause" | "resume" | "addEventListener" | "removeEventListener">;
  createUtterance(text: string): SpeechSynthesisUtterance;
}

export function systemSpeech(): SpeechEngine | null {
  if (typeof window === "undefined" || !window.speechSynthesis) return null;
  return { synth: window.speechSynthesis, createUtterance: (text) => new SpeechSynthesisUtterance(text) };
}
