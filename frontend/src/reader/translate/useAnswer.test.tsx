import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Translated, TranslationRequest, TranslatorId, WordSenses } from "../../translation/contracts";
import { type Asked, useAnswer } from "./useAnswer";

afterEach(cleanup);

const SENSES: WordSenses = { word: "road", base: null, credit: { name: "Google", license: null, url: null }, entries: [], chosen: null };
const answer = (text: string, more: Partial<Translated> = {}): Translated => ({ text, senses: null, from: "en", to: "pt-BR", translator: "google", skipped: [], ...more });

/** A translator that answers when the test says so. */
function translator() {
  const waiting: { request: TranslationRequest; resolve: (value: Translated) => void; reject: (reason: unknown) => void }[] = [];
  const translate = vi.fn((request: TranslationRequest) => new Promise<Translated>((resolve, reject) => void waiting.push({ request, resolve, reject })));
  const next = (text: string) => {
    const at = waiting.findIndex(({ request }) => request.text === text);
    if (at < 0) throw new Error(`nobody asked for ${text}`);
    return waiting.splice(at, 1)[0]!;
  };
  return {
    translate,
    asked: () => translate.mock.calls.map(([{ text, kind }]) => `${kind}: ${text}`),
    reply: (text: string, value: Translated) => act(async () => next(text).resolve(value)),
    fail: (text: string, code: string) => act(async () => next(text).reject({ code })),
  };
}

const ONE: Asked = { sentences: ["One road."], word: null, from: "en", to: "pt-BR" };
const WORD: Asked = { ...ONE, word: "road" };

function show(asked: Asked | null, chosen: TranslatorId = "google") {
  const backend = translator();
  const view = renderHook(({ asked, chosen }: { asked: Asked | null; chosen: TranslatorId }) => useAnswer(backend, asked, chosen), { initialProps: { asked, chosen } });
  return { ...backend, now: () => view.result.current, ask: (asked: Asked | null, chosen: TranslatorId = "google") => view.rerender({ asked, chosen }) };
}

describe("useAnswer", () => {
  it("waits, and then has the sentence", async () => {
    const { now, reply, translate } = show(ONE);
    expect(now()).toMatchObject({ text: "", pending: true, error: null });
    expect(translate).toHaveBeenCalledExactlyOnceWith({ text: "One road.", from: "en", to: "pt-BR", kind: "sentence" });
    await reply("One road.", answer("Uma estrada."));
    expect(now()).toMatchObject({ text: "Uma estrada.", pending: false, error: null, translator: "google" });
  });

  it("asks nothing with no text", () => {
    expect(show(null).asked()).toEqual([]);
  });

  it("does not ask again for the same sentence, on another word or back to it", async () => {
    const { ask, asked, reply, now } = show(WORD);
    await reply("One road.", answer("Uma estrada."));
    await reply("road", answer("estrada", { senses: SENSES }));
    expect(now().senses).toEqual(SENSES);
    ask({ ...ONE, word: "One" });
    expect(now()).toMatchObject({ text: "Uma estrada.", senses: null });
    ask({ ...ONE, sentences: ["Two roads."] });
    ask(WORD);
    expect(now()).toMatchObject({ text: "Uma estrada.", senses: SENSES });
    expect(asked()).toEqual(["sentence: One road.", "word: road", "word: One", "sentence: Two roads."]);
  });

  it("throws away an answer that came late", async () => {
    const { ask, reply, now } = show(ONE);
    ask({ ...ONE, sentences: ["Two roads."] });
    await reply("One road.", answer("Uma estrada."));
    expect(now()).toMatchObject({ text: "", pending: true });
    await reply("Two roads.", answer("Duas estradas."));
    expect(now().text).toBe("Duas estradas.");
  });

  it("asks for the senses only after the sentence, and only the chosen translator that has them", async () => {
    const { ask, asked, reply } = show(WORD);
    expect(asked()).toEqual(["sentence: One road."]);
    await reply("One road.", answer("Uma estrada."));
    expect(asked()).toEqual(["sentence: One road.", "word: road"]);
    for (const other of ["bing", "offline"] as const) {
      ask(WORD, other);
      await reply("One road.", answer("Uma rua.", { translator: other }));
      expect(asked().at(-1)).toBe("sentence: One road.");
    }
  });

  it("has no senses, and no error, when they fail or come from another translator", async () => {
    const { reply, fail, now, ask } = show(WORD);
    await reply("One road.", answer("Uma estrada."));
    await fail("road", "translator_blocked");
    expect(now()).toMatchObject({ text: "Uma estrada.", senses: null, error: null });
    ask({ ...ONE, word: "One" });
    // The model alone gets a word wrong too often to pass for a sense.
    await reply("One", answer("Um", { translator: "offline", skipped: [{ translator: "google", code: "translator_unavailable" }] }));
    expect(now()).toMatchObject({ text: "Uma estrada.", senses: null, error: null });
  });

  it("says why it failed, and tries again", async () => {
    const { fail, reply, now } = show(ONE);
    await fail("One road.", "translator_unavailable");
    expect(now()).toMatchObject({ text: "", pending: false, error: "translator_unavailable" });
    act(() => now().retry());
    expect(now()).toMatchObject({ pending: true, error: null });
    await reply("One road.", answer("Uma estrada."));
    expect(now()).toMatchObject({ text: "Uma estrada.", error: null });
  });

  it("tells who failed before, and asks the first one again next time", async () => {
    const skipped = [{ translator: "google" as const, code: "translator_unavailable" }];
    const { reply, now, ask, asked } = show(ONE);
    await reply("One road.", answer("Uma estrada.", { translator: "offline", skipped }));
    expect(now()).toMatchObject({ translator: "offline", skipped });
    ask(null);
    ask(ONE);
    expect(asked()).toHaveLength(2);
  });

  it("translates again when another translator is chosen", async () => {
    const { ask, reply, now, asked } = show(ONE);
    await reply("One road.", answer("Uma estrada."));
    ask(ONE, "bing");
    expect(now()).toMatchObject({ text: "", pending: true });
    await reply("One road.", answer("Uma rua.", { translator: "bing" }));
    expect(now()).toMatchObject({ text: "Uma rua.", translator: "bing" });
    expect(asked()).toHaveLength(2);
  });

  it("translates a paragraph a sentence at a time, and stops where it fails", async () => {
    const { reply, fail, now, asked } = show({ ...ONE, sentences: ["One road.", "Two roads.", "Three."] });
    expect(asked()).toEqual(["sentence: One road."]);
    await reply("One road.", answer("Uma estrada."));
    expect(now()).toMatchObject({ text: "Uma estrada.", pending: true });
    await fail("Two roads.", "translation_failed");
    expect(now()).toMatchObject({ text: "Uma estrada.", pending: false, error: "translation_failed" });
    expect(asked()).toHaveLength(2);
    // What is already translated is not asked again.
    act(() => now().retry());
    expect(asked().at(-1)).toBe("sentence: Two roads.");
    await reply("Two roads.", answer("Duas estradas."));
    await reply("Three.", answer("Três."));
    expect(now()).toMatchObject({ text: "Uma estrada. Duas estradas. Três.", pending: false });
    expect(asked()).toHaveLength(4);
  });

  it("refuses a passage that is too long, asking nobody", () => {
    const { now, asked } = show({ ...ONE, sentences: Array.from({ length: 40 }, () => "a".repeat(100)) });
    expect(now()).toMatchObject({ pending: false, error: "translation_too_long" });
    expect(asked()).toEqual([]);
  });
});
