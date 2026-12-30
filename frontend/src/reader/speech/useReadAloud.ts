import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MessageKey } from "../../i18n";
import type { SpeechCursor, SpeechEngine, SpeechSource, SpokenSentence } from "./types";

export type ReadingStatus = "idle" | "playing" | "paused";

interface Voice {
  voice: SpeechSynthesisVoice | null;
  /** Percent of the normal speed. */
  rate: number;
}

interface Session {
  cursor: SpeechCursor | null;
  sentence: SpokenSentence | null;
  /** Kept while it is said: some engines drop the events of a collected one. */
  utterance: SpeechSynthesisUtterance | null;
  paused: boolean;
  /** Goes up when what is being said or fetched must be ignored from now on. */
  turn: number;
}

const newSession = (turn: number): Session => ({ cursor: null, sentence: null, utterance: null, paused: false, turn });

/** Says the book sentence by sentence. `source` is read at the moment of each use. */
export function useReadAloud(engine: SpeechEngine | null, source: () => SpeechSource | undefined, voice: Voice) {
  const [status, setStatus] = useState<ReadingStatus>("idle");
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const latest = useRef({ engine, source, voice });
  latest.current = { engine, source, voice };
  const session = useRef<Session>(newSession(0));

  const controls = useMemo(() => {
    const silence = () => {
      const current = session.current;
      current.turn++;
      if (!current.utterance) return;
      current.utterance = null;
      latest.current.engine?.synth.cancel();
      // Cancelling while paused must not leave the engine paused.
      latest.current.engine?.synth.resume();
    };
    const end = (next: ReadingStatus, why: MessageKey | null = null) => {
      silence();
      session.current.cursor?.clear();
      session.current = newSession(session.current.turn);
      setStatus(next);
      setProblem(why);
    };

    const say = () => {
      const { engine, voice } = latest.current;
      const current = session.current;
      const { sentence } = current;
      if (!engine || !sentence) return;
      const turn = current.turn;
      const utterance = engine.createUtterance(sentence.text);
      if (voice.voice) {
        utterance.voice = voice.voice;
        utterance.lang = voice.voice.lang;
      }
      utterance.rate = voice.rate / 100;
      utterance.onboundary = (event) => {
        if (session.current.turn === turn) sentence.follow(event.charIndex);
      };
      utterance.onend = () => {
        if (session.current.turn !== turn) return;
        session.current.utterance = null;
        session.current.sentence = null;
        void advance(false);
      };
      utterance.onerror = () => {
        if (session.current.turn === turn) end("idle", "errorReadAloud");
      };
      current.utterance = utterance;
      engine.synth.speak(utterance);
    };

    /** Fetches the next sentence and says it, unless the user paused meanwhile. */
    const advance = async (first: boolean) => {
      const { cursor, turn } = session.current;
      if (!cursor) return;
      let sentence: SpokenSentence | null;
      try {
        sentence = await cursor.next();
      } catch {
        if (session.current.turn === turn) end("idle", "errorReadAloud");
        return;
      }
      if (session.current.turn !== turn) return;
      if (!sentence) return end("idle", first ? "nothingToRead" : null);
      session.current.sentence = sentence;
      sentence.show();
      if (!session.current.paused) say();
    };

    const play = () => {
      const current = session.current;
      setStatus("playing");
      setProblem(null);
      if (current.cursor) {
        current.paused = false;
        if (current.utterance) latest.current.engine?.synth.resume();
        // Without a sentence, one is still on its way and says itself.
        else say();
        return;
      }
      const opened = latest.current.source()?.open();
      if (!opened || !latest.current.engine) return end("idle");
      current.cursor = opened;
      current.paused = false;
      void advance(true);
    };

    return {
      play,
      pause() {
        if (!session.current.cursor) return;
        session.current.paused = true;
        latest.current.engine?.synth.pause();
        setStatus("paused");
      },
      stop: () => end("idle"),
      /** Something else is to be said: stops talking and waits, at the same sentence. */
      hold() {
        const current = session.current;
        if (!current.cursor) return;
        current.paused = true;
        // A sentence still on its way is kept for later.
        if (current.utterance) silence();
        setStatus("paused");
      },
      /** The user went somewhere else: stops here, and playing starts from the new place. */
      moved() {
        if (session.current.cursor) end("paused");
      },
      /** The voice or the speed changed: the sentence is said again with the new one. */
      restart() {
        const current = session.current;
        if (!current.utterance) return;
        silence();
        if (!current.paused) say();
      },
    };
  }, []);

  const restart = controls.restart;
  useEffect(() => restart(), [voice.voice?.name, voice.rate, restart]);
  // The engine goes on talking after the reader is gone.
  const stop = controls.stop;
  useEffect(() => () => stop(), [stop]);
  const clearProblem = useCallback(() => setProblem(null), []);
  return { status, problem, clearProblem, ...controls };
}
