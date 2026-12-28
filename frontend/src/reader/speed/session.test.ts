import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSentence, fakeSource } from "./fakeSpeed";
import { SpeedSession } from "./session";
import type { SpeedSentence } from "./types";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** At 300 words per minute: 200 ms a word, 500 at the end of a sentence, 700 of a paragraph. */
async function start(sentences: SpeedSentence[], speed = { wpm: 300 }) {
  const fake = fakeSource(sentences);
  const session = new SpeedSession(fake.source, () => speed.wpm, () => {});
  await vi.advanceTimersByTimeAsync(0);
  const word = () => session.state.words[session.state.at]?.text;
  const after = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    return word();
  };
  return { ...fake, session, speed, word, after };
}

describe("SpeedSession", () => {
  it("opens paused at the first word", async () => {
    const { session, word, after } = await start([fakeSentence("One two.")]);
    expect([session.state.status, word()]).toEqual(["paused", "One"]);
    expect(await after(5_000)).toBe("One");
  });

  it("gives each word its time, through the sentences and the paragraphs", async () => {
    const { session, word, after } = await start([fakeSentence("One two."), fakeSentence("Three.", { endsBlock: true }), fakeSentence("Four.")]);
    session.play();
    expect(await after(199)).toBe("One");
    expect(await after(1)).toBe("two.");
    expect(await after(499)).toBe("two.");
    expect(await after(1)).toBe("Three.");
    expect(await after(699)).toBe("Three.");
    expect(await after(1)).toBe("Four.");
    expect(word()).toBe("Four.");
  });

  it("tells the book which word is on, so it turns the page", async () => {
    const sentence = fakeSentence("One two three.");
    const { session, after } = await start([sentence]);
    expect(sentence.show).toHaveBeenCalledOnce();
    session.play();
    await after(400);
    expect(sentence.follow.mock.calls).toEqual([[4], [8]]);
  });

  it("pauses at the word and goes on from it", async () => {
    const { session, after } = await start([fakeSentence("One two three.")]);
    session.play();
    await after(250);
    session.pause();
    expect(await after(5_000)).toBe("two");
    session.play();
    expect(await after(199)).toBe("two");
    expect(await after(1)).toBe("three.");
  });

  it("takes a new speed at the next word", async () => {
    const { session, speed, after } = await start([fakeSentence("One two three.")]);
    session.play();
    speed.wpm = 600;
    expect(await after(200)).toBe("two");
    expect(await after(100)).toBe("three.");
  });

  it("starts the sentence again and, from its start, goes to the one before", async () => {
    const first = fakeSentence("One two three.");
    const { session, word, after } = await start([first, fakeSentence("Four five six.")]);
    session.play();
    await after(900 + 400);
    expect(word()).toBe("six.");
    session.back();
    expect([word(), session.state.status]).toEqual(["Four", "playing"]);
    session.back();
    expect(word()).toBe("One");
    expect(first.show).toHaveBeenCalledTimes(2);
    session.back();
    expect(word()).toBe("One");
    // Forward again, the book is not asked for what it already gave.
    expect(await after(900)).toBe("Four");
  });

  it("does not go back to a chapter that is not on screen anymore", async () => {
    const { session, word, after } = await start([fakeSentence("One.", { chapter: {} }), fakeSentence("Two.", { chapter: {} })]);
    session.play();
    await after(500);
    session.back();
    expect(word()).toBe("Two.");
  });

  it("stops at the end of the book, and can start the last sentence again", async () => {
    const { session, after, word } = await start([fakeSentence("One two.")]);
    session.play();
    expect(await after(700)).toBe("two.");
    expect(session.state).toMatchObject({ status: "ended", problem: null });
    session.back();
    expect([word(), session.state.status]).toEqual(["One", "paused"]);
  });

  it("says when there is nothing to read", async () => {
    const { session } = await start([]);
    expect(session.state).toMatchObject({ status: "ended", problem: "nothingToRead" });
  });

  it("stops and says so when the next chapter does not open", async () => {
    const { session, next, after } = await start([fakeSentence("One.")]);
    next.mockRejectedValueOnce(new Error("timeout"));
    session.play();
    await after(500);
    expect(session.state).toMatchObject({ status: "ended", problem: "errorSpeedReading" });
  });

  it("does not run to make up for the time the window was stopped", async () => {
    const { session, word, after } = await start([fakeSentence("One two three four five.")]);
    session.play();
    // The clock goes on, but the timer comes ten seconds late.
    vi.setSystemTime(Date.now());
    const late = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 10_000);
    await after(200);
    expect(word()).toBe("two");
    late.mockReturnValue(late.mock.results.at(-1)?.value as number);
    expect(await after(140)).toBe("two");
  });

  it("does nothing more once closed", async () => {
    const { session, clear, after } = await start([fakeSentence("One two.")]);
    session.play();
    session.close();
    expect(clear).toHaveBeenCalledOnce();
    expect(await after(5_000)).toBe("One");
    expect(session.isHere()).toBe(false);
  });
});
