import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Translated, TranslationRequest, TranslatorId, WordRequest, WordSenses } from "../../translation/contracts";
import { type AskedWord, useWordAnswer } from "./useWordAnswer";

afterEach(cleanup);

const senses = (name: string, text: string): WordSenses => ({ word: "road", base: null, credit: { name, license: null, url: null }, entries: [{ pos: "noun", ipa: null, note: null, senses: [{ text, hint: null, region: null }] }], chosen: null });
const GOOGLE = senses("Google", "estrada");
const MINE = senses("Mine", "rua");
const answer = (text: string, more: Partial<Translated> = {}): Translated => ({ text, senses: null, from: "en", to: "pt-BR", translator: "google", skipped: [], ...more });
const ROAD: AskedWord = { word: "road", from: "en", to: "pt-BR" };

async function show(chosen: TranslatorId, listed: WordSenses[], translated: Translated | string, asked: AskedWord = ROAD) {
  const lookUpWord = vi.fn(async (_request: WordRequest) => listed);
  const translate = vi.fn(async (_request: TranslationRequest) => (typeof translated === "string" ? Promise.reject({ code: translated }) : translated));
  const backend = { lookUpWord, translate };
  const states: string[] = [];
  const view = renderHook(
    ({ asked }: { asked: AskedWord | null }) => {
      const answer = useWordAnswer(backend, asked, chosen);
      if (states.at(-1) !== answer.state) states.push(answer.state);
      return answer;
    },
    { initialProps: { asked: asked as AskedWord | null } },
  );
  await act(async () => {});
  return { lookUpWord, translate, states, now: () => view.result.current, ask: async (asked: AskedWord | null) => (view.rerender({ asked }), act(async () => {})) };
}

describe("useWordAnswer", () => {
  it("asks the chosen online translator that has senses for the word alone, and shows them first", async () => {
    const { now, translate, lookUpWord } = await show("google", [MINE], answer("estrada", { senses: GOOGLE }));
    expect(now()).toEqual({ state: "known", found: [GOOGLE, MINE], alone: null, translator: "google", skipped: [] });
    expect(translate).toHaveBeenCalledExactlyOnceWith({ text: "road", from: "en", to: "pt-BR", kind: "word" });
    // There is no translated sentence to point at a sense.
    expect(lookUpWord).toHaveBeenCalledExactlyOnceWith({ word: "road", from: "en", to: "pt-BR", translation: null });
  });

  it("shows the translation of the word when nobody has its senses", async () => {
    expect((await show("google", [], answer("estrada"))).now()).toMatchObject({ state: "known", found: [], alone: "estrada" });
    expect((await show("bing", [], answer("rua", { translator: "bing" }))).now()).toMatchObject({ state: "known", found: [], alone: "rua" });
    // Bing stood in for Google.
    const skipped = [{ translator: "google" as const, code: "translator_blocked" }];
    expect((await show("google", [], answer("rua", { translator: "bing", skipped }))).now()).toEqual({ state: "known", found: [], alone: "rua", translator: "bing", skipped });
  });

  it("sends nothing out for a word a dictionary has, when the translator has no senses", async () => {
    const { now, translate } = await show("bing", [MINE], answer("rua", { translator: "bing" }));
    expect(now()).toEqual({ state: "known", found: [MINE], alone: null, translator: null, skipped: [] });
    expect(translate).not.toHaveBeenCalled();
  });

  it("never asks the model for a word, nor believes it when it stands in", async () => {
    const offline = await show("offline", [], answer("x"));
    expect(offline.now()).toMatchObject({ state: "unknown", found: [], alone: null });
    expect(offline.translate).not.toHaveBeenCalled();
    expect((await show("google", [], answer("x", { translator: "offline" }))).now().state).toBe("unknown");
  });

  it("says that the dictionary stood in for the internet, but not for another translator", async () => {
    const skipped = [{ translator: "google" as const, code: "translator_unavailable" }];
    expect((await show("google", [MINE], answer("x", { translator: "offline", skipped }))).now()).toMatchObject({ found: [MINE], translator: "offline", skipped });
    expect((await show("google", [MINE], answer("x", { translator: "bing", skipped }))).now()).toMatchObject({ found: [MINE], translator: null, skipped: [] });
  });

  it("does not give the answer of a translator to the next one", async () => {
    const states: string[] = [];
    const backend = { lookUpWord: async () => [], translate: vi.fn(async () => Promise.reject({ code: "translator_blocked" })) };
    const { rerender } = renderHook(({ chosen }: { chosen: TranslatorId }) => states.push(useWordAnswer(backend, ROAD, chosen).state), { initialProps: { chosen: "google" as TranslatorId } });
    await act(async () => {});
    expect(states.at(-1)).toBe("unknown");
    states.length = 0;
    rerender({ chosen: "bing" });
    expect(states).not.toContain("unknown");
    await act(async () => {});
    expect(states.at(-1)).toBe("unknown");
  });

  it("falls back to the dictionaries when the internet fails", async () => {
    expect((await show("google", [MINE], "translator_unavailable")).now()).toMatchObject({ state: "known", found: [MINE], alone: null });
    expect((await show("google", [], "translator_unavailable")).now().state).toBe("unknown");
  });

  it("asks no dictionary without the language of the book", async () => {
    const { now, lookUpWord } = await show("google", [MINE], answer("estrada", { senses: GOOGLE }), { ...ROAD, from: null });
    expect(lookUpWord).not.toHaveBeenCalled();
    expect(now().found).toEqual([GOOGLE]);
  });

  it("does not count a dictionary that has the word and nothing to say", async () => {
    const onlySound = { ...MINE, entries: [{ pos: null, ipa: "/x/", note: null, senses: [] }] };
    expect((await show("offline", [onlySound], answer("x"))).now().state).toBe("unknown");
    expect((await show("offline", [{ ...MINE, entries: [] }], answer("x"))).now().state).toBe("unknown");
  });

  it("tells the wait for the internet from the one for the dictionaries", async () => {
    expect((await show("bing", [], answer("rua", { translator: "bing" }))).states).toEqual(["looking", "waiting", "known"]);
    expect((await show("offline", [MINE], answer("x"))).states).toEqual(["looking", "known"]);
  });

  it("keeps the reading of a word that a dictionary explains", async () => {
    const { now } = await show("google", [MINE], answer("road", { pronunciation: "michi" }));
    expect(now()).toMatchObject({ found: [MINE], pronunciation: "michi" });
  });

  it("asks the internet once for each word", async () => {
    const { ask, translate, now } = await show("google", [], answer("estrada"));
    await ask(null);
    expect(now().found).toEqual([]);
    await ask(ROAD);
    expect(now().alone).toBe("estrada");
    expect(translate).toHaveBeenCalledOnce();
  });
});
