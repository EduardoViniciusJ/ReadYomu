import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ReactElement, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSnapshot } from "../../contracts";
import { messages } from "../../i18n";
import type { TranslationRequest, TranslatorId, WordRequest, WordSenses } from "../../translation/contracts";
import type { SavedWord } from "../../vocabulary/contracts";
import type { BookSelection } from "../types";
import type { PlacedText } from "./textAt";
import { LEAVE_MS, SETTLED_MS, useTranslationBalloon } from "./useTranslationBalloon";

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
  const spot = range.cloneRange();
  return { sentences: [sentence], word, range, spot, rect: new DOMRect(), place: () => ({ segment: 0, offset: 4, anchor: { cfi: "epubcfi(/6/2)" } }) };
}

async function show({ from = "en" as string | null, hover = true, blocked = false, translator = "offline" as TranslatorId, hasWord = true } = {}) {
  const translate = vi.fn(async ({ text, from, to }: TranslationRequest) => ({ text: `<${text}>`, senses: null, from, to, translator, skipped: [] }));
  const saveWord = vi.fn(async () => ({ status: "saved" }) as SavedWord);
  const setTranslationHover = vi.fn(async () => ({}) as AppSnapshot);
  const lookUpWord = vi.fn(async ({ word }: WordRequest): Promise<WordSenses[]> => (!hasWord ? [] : [
    { word, base: null, credit: { name: "Mine", license: null, url: null }, entries: [{ pos: "noun", ipa: null, note: null, senses: [{ text: `[${word}]`, hint: null, region: null }] }], chosen: null },
  ]));
  const backend = { translate, lookUpWord, setTranslationHover, listTranslators: async () => (["offline", "google"] as const).map((id) => ({ id, state: "ready" as const, from: [], to: [], detects: false })), setTranslator: async () => ({}) as AppSnapshot };
  let balloon = null as unknown as ReturnType<typeof useTranslationBalloon>;
  function Host({ blocked, selected = null, chosen = translator }: { blocked: boolean; selected?: BookSelection | null; chosen?: TranslatorId }) {
    const menu = useRef(null);
    balloon = useTranslationBalloon({ backend, selected, menu, saved: { translator: chosen, onlineNoticeSeen: false, hover }, from, to: "pt-BR", blocked, onError: () => {}, onOpenLink: () => {}, saveWord, t });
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
    choose: async (chosen: TranslatorId) => {
      view.rerender(<Host blocked={false} chosen={chosen} />);
      await settle();
    },
    select: async (selected: BookSelection | null) => {
      view.rerender(<Host blocked={false} selected={selected} />);
      await settle();
      await wait(SETTLED_MS);
    },
    grow: async (selected: BookSelection, ms: number) => {
      view.rerender(<Host blocked={false} selected={selected} />);
      await wait(ms);
    },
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
    const { rest, translate } = await show({ hasWord: false });
    const text = pointed("One road.", "One");
    await rest(text);
    expect(shown()).toContain("<One road.>");
    await rest({ ...text, word: "road" });
    expect(shown()).toContain("<One road.>");
    expect(translate).toHaveBeenCalledOnce();
    await rest(pointed("Two roads."));
    expect(shown()).toContain("<Two roads.>");
  });

  it("shows only the dictionary of a word, and does not ask for its sentence", async () => {
    const { rest, lookUpWord, translate, now } = await show();
    await rest(pointed("One road."));
    expect(lookUpWord).not.toHaveBeenCalled();
    await rest(pointed("One road.", "road"));
    expect(lookUpWord).toHaveBeenCalledExactlyOnceWith({ word: "road", from: "en", to: "pt-BR", translation: null });
    expect(shown()).toContain("[road]");
    expect(shown()).not.toContain("<");
    expect(translate.mock.calls.map(([{ text }]) => text)).toEqual(["One road."]);
    expect(now().watcher.isWhole()).toBe(false);
  });

  it("still asks the dictionaries when nobody could translate", async () => {
    const { rest, translate, lookUpWord } = await show({ translator: "google" });
    translate.mockRejectedValueOnce({ code: "translator_unavailable" });
    await rest(pointed("One road.", "road"));
    expect(lookUpWord).toHaveBeenCalledExactlyOnceWith({ word: "road", from: "en", to: "pt-BR", translation: null });
    expect(shown()).toContain("[road]");
  });

  it("translates the sentence when the computer has nothing of the word", async () => {
    const { rest, translate, now } = await show({ hasWord: false });
    await rest(pointed("One road.", "road"));
    expect(translate).toHaveBeenCalledExactlyOnceWith({ text: "One road.", from: "en", to: "pt-BR", kind: "sentence" });
    expect(shown()).toContain("<One road.>");
    // The mouse may go over all that is translated.
    expect(now().watcher.isWhole()).toBe(true);
  });

  it("shows the translation of the word when an online translator has only that", async () => {
    const { rest, translate, now } = await show({ hasWord: false, translator: "bing" });
    await rest(pointed("One road.", "road"));
    expect(translate).toHaveBeenCalledExactlyOnceWith({ text: "road", from: "en", to: "pt-BR", kind: "word" });
    expect(shown()).toContain("<road>");
    expect(now().watcher.isWhole()).toBe(false);
  });

  it("sends only the word to an online translator chosen with the sentence on screen", async () => {
    const { rest, choose, translate } = await show({ hasWord: false });
    await rest(pointed("One road.", "road"));
    translate.mockClear();
    translate.mockImplementation(async ({ text, from, to }) => ({ text: `<${text}>`, senses: null, from, to, translator: "google", skipped: [] }));
    await choose("google");
    expect(translate.mock.calls.map(([{ text }]) => text)).toEqual(["road"]);
    expect(shown()).toContain("<road>");
  });

  it("goes to the same word further on in the sentence", async () => {
    const { rest, now } = await show();
    const text = pointed("On and on.", "on");
    await rest(text);
    const spot = text.range.cloneRange();
    spot.setStart(text.range.startContainer.firstChild!, 7);
    const before = now().balloon;
    await rest({ ...text, spot, rect: new DOMRect(50, 0, 10, 10) });
    expect((before as ReactElement<{ rect: DOMRect }>).props.rect.x).toBe(0);
    expect((now().balloon as ReactElement<{ rect: DOMRect }>).props.rect.x).toBe(50);
  });

  it("underlines only what it translates", async () => {
    const marked: Range[] = [];
    vi.stubGlobal("Highlight", class { constructor(range: Range) { marked.push(range); } });
    vi.stubGlobal("CSS", { highlights: new Map() });
    const text = pointed("One road.", "road");
    const known = await show();
    await known.rest(text);
    expect(marked.at(-1)).toBe(text.spot);
    cleanup();
    const unknown = await show({ hasWord: false });
    await unknown.rest(text);
    expect(marked.at(-1)).toBe(text.range);
    vi.unstubAllGlobals();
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
    fireEvent.mouseMove(screen.getByRole("dialog"));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.saveWord })));
    expect(saveWord).toHaveBeenCalledExactlyOnceWith({ word: "road", sentence: "One road.", translation: "[road]", place: { segment: 0, offset: 4, anchor: { cfi: "epubcfi(/6/2)" } } }, false);
  });

  it("gives the mouse time to get to the balloon", async () => {
    const { rest, run } = await show();
    await rest(pointed("One road."));
    await run(({ watcher }) => watcher.out());
    await wait(LEAVE_MS - 1);
    fireEvent.mouseMove(screen.getByRole("dialog"));
    await wait(LEAVE_MS * 2);
    expect(shown()).not.toBeNull();
    fireEvent.mouseLeave(screen.getByRole("dialog"));
    await wait(LEAVE_MS);
    expect(shown()).toBeNull();
  });

  it("keeps the notice of the online translators when the mouse is off the balloon", async () => {
    const { rest, run, now } = await show();
    await rest(pointed("One road."));
    fireEvent.mouseMove(screen.getByRole("dialog"));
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

  describe("with text selected", () => {
    const selection = (text: string, more: Partial<BookSelection> = {}): BookSelection => ({ place: null, text, rect: new DOMRect(), ...more });

    it("translates it by itself and stays, until nothing is selected", async () => {
      const { select, run, now } = await show();
      await select(selection("One road. Two roads."));
      expect(shown()).toContain("<One road.> <Two roads.>");
      expect(now().watcher.isOn()).toBe(false);
      await run(({ watcher }) => watcher.out());
      await wait(LEAVE_MS * 2);
      expect(shown()).not.toBeNull();
      await select(null);
      expect(shown()).toBeNull();
      expect(now().watcher.isOn()).toBe(true);
    });

    it("shows the dictionary of a single word, and keeps the sentence around it", async () => {
      const { select, translate, saveWord } = await show();
      await select(selection("road", { place: { segment: 0, offset: 4, anchor: { cfi: "x" }, quote: "road", prefix: "", suffix: "" }, sentence: () => "One road." }));
      expect(shown()).toContain("[road]");
      expect(translate).not.toHaveBeenCalled();
      fireEvent.mouseMove(screen.getByRole("dialog"));
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.saveWord })));
      expect(saveWord).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ word: "road", sentence: "One road.", translation: "[road]" }), false);
    });

    it("waits for a selection still growing", async () => {
      const { grow, translate } = await show();
      for (const text of ["One", "One r", "One road"]) await grow(selection(text), SETTLED_MS - 1);
      expect(translate).not.toHaveBeenCalled();
      await wait(1);
      expect(translate.mock.calls.map(([{ text }]) => text)).toEqual(["One road"]);
    });

    it("does nothing by itself when off", async () => {
      const { select, translate } = await show({ hover: false });
      await select(selection("One road."));
      expect(shown()).toBeNull();
      expect(translate).not.toHaveBeenCalled();
    });

    it("leaves alone what a button opened", async () => {
      const { select, run } = await show({ hover: false });
      await select(selection("One road."));
      await run((it) => it.translate(selection("One road.")));
      await select(null);
      expect(shown()).toContain("<One road.>");
    });
  });

  it("explains that a selection is already in the language", async () => {
    const { run, translate } = await show({ from: "pt" });
    await run((it) => it.translate({ place: null, text: "Uma estrada.", rect: new DOMRect() }));
    expect(shown()).toContain(t.balloonSameLanguage);
    expect(translate).not.toHaveBeenCalled();
  });
});
