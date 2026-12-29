import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSnapshot } from "../../contracts";
import { messages } from "../../i18n";
import type { TranslationRequest, WordRequest, WordSenses } from "../../translation/contracts";
import type { SavedWord } from "../../vocabulary/contracts";
import type { PlacedText } from "./textAt";
import { LEAVE_MS, useTranslationBalloon } from "./useTranslationBalloon";

const t = messages("en");
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function pointed(sentence: string, word: string | null = null): PlacedText {
  const element = document.createElement("p");
  element.textContent = sentence;
  const range = document.createRange();
  range.selectNodeContents(element);
  return { sentences: [sentence], word, range, spot: range, rect: new DOMRect(), place: () => ({ segment: 0, offset: 4, anchor: { cfi: "epubcfi(/6/2)" } }) };
}

async function show({ from = "en" as string | null, hover = true, blocked = false } = {}) {
  const translate = vi.fn(async ({ text, from, to }: TranslationRequest) => ({ text: `<${text}>`, senses: null, from, to, translator: "offline" as const, skipped: [] }));
  const saveWord = vi.fn(async () => ({ status: "saved" }) as SavedWord);
  const setTranslationHover = vi.fn(async () => ({}) as AppSnapshot);
  const lookUpWord = vi.fn(async ({ word }: WordRequest): Promise<WordSenses[]> => [
    { word, base: null, credit: { name: "Mine", license: null, url: null }, entries: [{ pos: "noun", ipa: null, note: null, senses: [{ text: `[${word}]`, hint: null, region: null }] }], chosen: null },
  ]);
  const backend = { translate, lookUpWord, setTranslationHover, listTranslators: async () => (["offline", "google"] as const).map((id) => ({ id, state: "ready" as const, from: [], to: [], detects: false })), setTranslator: async () => ({}) as AppSnapshot };
  let balloon = null as unknown as ReturnType<typeof useTranslationBalloon>;
  function Host({ blocked }: { blocked: boolean }) {
    balloon = useTranslationBalloon({ backend, saved: { translator: "offline", onlineNoticeSeen: false, hover }, from, to: "pt-BR", blocked, onError: () => {}, onOpenLink: () => {}, saveWord, t });
    return balloon.balloon;
  }
  const view = render(<Host blocked={blocked} />);
  const settle = () => act(async () => {});
  return {
    translate,
    lookUpWord,
    saveWord,
    setTranslationHover,
    now: () => balloon,
    block: () => view.rerender(<Host blocked />),
    rest: async (text: PlacedText) => {
      act(() => balloon.watcher.rest(text));
      await settle();
    },
    run: async (what: (it: typeof balloon) => void) => {
      act(() => what(balloon));
      await settle();
    },
  };
}

const shown = () => screen.queryByRole("dialog", { name: t.translation })?.textContent ?? null;
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("useTranslationBalloon", () => {
  it("keeps the translation on another word of the same sentence", async () => {
    const { rest, translate } = await show();
    const text = pointed("One road.", "One");
    await rest(text);
    expect(shown()).toContain("<One road.>");
    await rest({ ...text, word: "road" });
    expect(shown()).toContain("<One road.>");
    expect(translate).toHaveBeenCalledOnce();
    await rest(pointed("Two roads."));
    expect(shown()).toContain("<Two roads.>");
  });

  it("asks the dictionaries about the word, once the sentence is translated", async () => {
    const { rest, lookUpWord } = await show();
    await rest(pointed("One road."));
    expect(lookUpWord).not.toHaveBeenCalled();
    await rest(pointed("One road.", "road"));
    expect(lookUpWord).toHaveBeenCalledExactlyOnceWith({ word: "road", from: "en", to: "pt-BR", translation: "<One road.>" });
    expect(shown()).toContain("[road]");
  });

  it("still asks the dictionaries when nobody could translate", async () => {
    const { rest, translate, lookUpWord } = await show();
    translate.mockRejectedValueOnce({ code: "translator_unavailable" });
    await rest(pointed("One road.", "road"));
    expect(lookUpWord).toHaveBeenCalledExactlyOnceWith({ word: "road", from: "en", to: "pt-BR", translation: null });
    expect(shown()).toContain("[road]");
  });

  it("asks no dictionary when the language of the book is not known", async () => {
    const { rest, lookUpWord } = await show({ from: null });
    await rest(pointed("One road.", "road"));
    expect(lookUpWord).not.toHaveBeenCalled();
  });

  it("keeps a word to study, and only a word", async () => {
    const { rest, saveWord } = await show();
    await rest(pointed("One road."));
    expect(screen.queryByRole("button", { name: t.saveWord })).toBeNull();
    await rest(pointed("One road.", "road"));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.saveWord })));
    expect(saveWord).toHaveBeenCalledExactlyOnceWith({ word: "road", sentence: "One road.", translation: "[road]", place: { segment: 0, offset: 4, anchor: { cfi: "epubcfi(/6/2)" } } }, false);
  });

  it("gives the mouse time to get to the balloon", async () => {
    const { rest, run } = await show();
    await rest(pointed("One road."));
    await run(({ watcher }) => watcher.out());
    await wait(LEAVE_MS - 1);
    fireEvent.mouseEnter(screen.getByRole("dialog"));
    await wait(LEAVE_MS * 2);
    expect(shown()).not.toBeNull();
    fireEvent.mouseLeave(screen.getByRole("dialog"));
    await wait(LEAVE_MS);
    expect(shown()).toBeNull();
  });

  it("keeps the notice of the online translators when the mouse is off the balloon", async () => {
    const { rest, run, now } = await show();
    await rest(pointed("One road."));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "google" } });
    // The list opens over the text: the mouse is there when the notice covers it.
    await run(({ watcher }) => watcher.out());
    await wait(LEAVE_MS * 2);
    expect(screen.queryByText(t.onlineNoticeTitle)).not.toBeNull();
    expect(now().watcher.isOn()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: t.cancel }));
    expect(now().watcher.isOn()).toBe(true);
    await run(({ watcher }) => watcher.out());
    await wait(LEAVE_MS);
    expect(shown()).toBeNull();
  });

  it("closes when the page turns", async () => {
    const { rest, run } = await show();
    await rest(pointed("One road."));
    await run(({ watcher }) => watcher.close());
    expect(shown()).toBeNull();
  });

  it("is off when turned off, with something over the book or in a book already in the language", async () => {
    expect((await show()).now().watcher.isOn()).toBe(true);
    expect((await show({ from: null })).now().watcher.isOn()).toBe(true);
    expect((await show({ hover: false })).now().watcher.isOn()).toBe(false);
    expect((await show({ blocked: true })).now().watcher.isOn()).toBe(false);
    expect((await show({ from: "pt" })).now().watcher.isOn()).toBe(false);
  });

  it("goes away when something opens over the book", async () => {
    const { rest, block } = await show();
    await rest(pointed("One road."));
    block();
    expect(shown()).toBeNull();
  });

  it("turns off and on", async () => {
    const { run, setTranslationHover } = await show();
    await run(({ toggle }) => toggle());
    expect(setTranslationHover).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("translates a selection a sentence at a time, also when off, and stays until closed", async () => {
    const { run, now, translate } = await show({ hover: false });
    await run(({ translate }) => translate({ place: null, text: "Mr. Smith left. He ran.", rect: new DOMRect() }));
    expect(shown()).toContain("<Mr. Smith left.> <He ran.>");
    expect(translate.mock.calls.map(([{ text }]) => text)).toEqual(["Mr. Smith left.", "He ran."]);
    await run(({ watcher }) => watcher.out());
    await wait(LEAVE_MS * 2);
    expect(shown()).not.toBeNull();
    expect(now().watcher.isOn()).toBe(false);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(shown()).toBeNull();
  });

  it("explains that a selection is already in the language", async () => {
    const { run, translate } = await show({ from: "pt" });
    await run((it) => it.translate({ place: null, text: "Uma estrada.", rect: new DOMRect() }));
    expect(shown()).toContain(t.balloonSameLanguage);
    expect(translate).not.toHaveBeenCalled();
  });
});
