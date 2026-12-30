import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { fakeSpeech, voice } from "./fakeSpeech";
import type { SpokenSentence } from "./types";
import { useReadAloud } from "./useReadAloud";
import { useSayOnce } from "./useSayOnce";

const VOICES = [voice("Ann", "en-US", { default: true }), voice("Ben", "en-GB"), voice("Yui", "ja-JP")];
const SAVED = { rate: 150, voices: { en: "Ben" } };

const sentence = (text: string): SpokenSentence => ({ text, show: vi.fn(), follow: vi.fn() });

function start(next?: () => Promise<SpokenSentence | null>) {
  const speech = fakeSpeech(VOICES);
  const queue = [sentence("One."), sentence("Two.")];
  const cursor = { next: vi.fn(next ?? (async () => queue.shift() ?? null)), clear: vi.fn() };
  const source = () => ({ open: () => cursor });
  const shown = renderHook(() => {
    const reading = useReadAloud(speech.engine, source, { voice: null, rate: 100 });
    return { reading, words: useSayOnce(speech.engine, VOICES, SAVED, null, reading.hold) };
  });
  return { ...speech, ...shown };
}

it("says a text in the saved voice of its language, at the saved speed", async () => {
  const { result, last } = start();
  await act(async () => result.current.words.say("road", "en"));
  expect(last()).toMatchObject({ text: "road", rate: 1.5 });
  expect(last().voice?.name).toBe("Ben");
  await act(async () => result.current.words.say("道", "ja"));
  expect(last().voice?.name).toBe("Yui");
});

it("cannot say a language without a voice, or an unknown one", async () => {
  const { result, said } = start();
  expect(result.current.words.canSay("ja")).toBe(true);
  expect(result.current.words.canSay("fr")).toBe(false);
  expect(result.current.words.canSay(null)).toBe(false);
  await act(async () => result.current.words.say("route", "fr"));
  expect(said).toHaveLength(0);
});

it("pauses the reading, which stays paused and then says its sentence again", async () => {
  const { result, said, last, synth } = start();
  await act(async () => result.current.reading.play());
  const first = last();
  await act(async () => result.current.words.say("road", "en"));
  // What the engine says of the sentence it was made to drop changes nothing.
  await act(async () => first.onerror?.());
  expect(result.current.reading.status).toBe("paused");
  expect(result.current.reading.problem).toBeNull();
  expect(synth.cancel).toHaveBeenCalled();
  await act(async () => result.current.reading.play());
  expect(said.map(({ text }) => text)).toEqual(["One.", "road", "One."]);
});

it("pauses the reading also while the next sentence is on its way", async () => {
  let arrive: (next: SpokenSentence) => void = () => {};
  const { result, said } = start(() => new Promise((resolve) => (arrive = resolve)));
  await act(async () => result.current.reading.play());
  await act(async () => result.current.words.say("road", "en"));
  await act(async () => arrive(sentence("One.")));
  expect(said.map(({ text }) => text)).toEqual(["road"]);
  await act(async () => result.current.reading.play());
  expect(said.map(({ text }) => text)).toEqual(["road", "One."]);
});

it("stays quiet after the book is closed", async () => {
  const { result, synth, unmount } = start();
  await act(async () => result.current.words.say("road", "en"));
  synth.cancel.mockClear();
  unmount();
  expect(synth.cancel).toHaveBeenCalled();
});
