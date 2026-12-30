// The languages, the voice and the pronunciation in the balloon, inside the reader.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppSnapshot, Backend, BookSummary } from "../../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import type { TranslationSettings } from "../../translation/contracts";
import { Reader } from "../Reader";
import { fakeSpeech, voice } from "../speech/fakeSpeech";
import type { BookViewControls, BookViewProps } from "../types";

afterEach(cleanup);
const t = messages("en");
const book: BookSummary = { id: "b1", title: "The Salt Road", author: null, language: "en", format: "epub", status: "reading", progress: 0, lastOpenedAt: null, importedAt: 0, pageCount: null };

async function open({ target = undefined as string | undefined, translator = "google" as TranslationSettings["translator"], language = "en" as string | null, voices = [voice("Ann", "en-US", { default: true })], pronunciation = undefined as string | undefined } = {}) {
  let chosen = language;
  const sample = sampleBackend(0);
  const setBookLanguage = vi.fn(async (_: string, next: string | null) => (chosen = next ?? language));
  const setTranslationTarget = vi.fn();
  const translate = vi.fn<Backend["translate"]>(async ({ text, from, to }) => ({ text: `[${to}] ${text}`, senses: null, from, to, translator, skipped: [], pronunciation }));
  const speech = fakeSpeech(voices);
  const controls = { focus: vi.fn(), clearSelection: vi.fn(), place: () => null, savePosition: async () => {}, clearMark: vi.fn() } as unknown as BookViewControls;
  let props: BookViewProps | null = null;
  const View = (next: BookViewProps) => {
    props = next;
    return null;
  };
  function Host() {
    const [settings, setSettings] = useState<TranslationSettings>({ translator, onlineNoticeSeen: true, hover: true, target });
    const backend: Backend = {
      ...sample,
      getBookLanguage: async () => chosen,
      setBookLanguage,
      translate,
      lookUpWord: async () => [],
      setTranslationTarget: async (target) => {
        setTranslationTarget(target);
        setSettings((current) => ({ ...current, target }));
        return {} as AppSnapshot;
      },
    };
    const [kept] = useState(backend);
    return <Reader backend={kept} book={{ ...book, language }} language="en" t={t} settings={DEFAULT_READING_SETTINGS} onClose={() => {}} views={{ epub: View, txt: View, pdf: View }} engine={speech.engine} translation={settings} />;
  }
  render(<Host />);
  const view = () => props as unknown as BookViewProps;
  await act(async () => view().onReady([], controls));
  /** Asks with the button of the selection, and moves the mouse over the balloon. */
  const select = async (text: string) => {
    await act(async () => view().onSelection({ place: null, text, rect: new DOMRect() }));
    const button = screen.queryByRole("button", { name: t.translateName });
    if (button) await act(async () => void fireEvent.click(button));
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 300))));
    const balloon = screen.getByRole("dialog", { name: t.translation });
    await act(async () => void fireEvent.mouseMove(balloon));
    return within(balloon);
  };
  return { select, translate, setBookLanguage, setTranslationTarget, ...speech };
}

const listen = (balloon: ReturnType<typeof within>) => balloon.getByRole("button", { name: t.speak }) as HTMLButtonElement;
const list = (balloon: ReturnType<typeof within>, name: string) => balloon.getByRole("combobox", { name }) as HTMLSelectElement;
const disabled = (select: HTMLSelectElement) => Array.from(select.options).filter((option) => option.disabled).map((option) => option.value);

describe("the languages in the balloon", () => {
  it("shows the pair in use and translates again when the target changes", async () => {
    const { select, translate, setTranslationTarget } = await open();
    const balloon = await select("The road.");
    expect(list(balloon, t.bookLanguage).value).toBe("en");
    expect(list(balloon, t.translationTarget).value).toBe("en");
    await act(async () => void fireEvent.change(list(balloon, t.translationTarget), { target: { value: "ja" } }));
    expect(setTranslationTarget).toHaveBeenLastCalledWith("ja");
    expect(translate).toHaveBeenLastCalledWith(expect.objectContaining({ from: "en", to: "ja" }));
  });

  it("corrects the language of the book, and goes back to the one of the text", async () => {
    const { select, setBookLanguage } = await open({ language: "es" });
    const balloon = await select("El camino.");
    await act(async () => void fireEvent.change(list(balloon, t.bookLanguage), { target: { value: "pt" } }));
    expect(setBookLanguage).toHaveBeenLastCalledWith("b1", "pt");
    await act(async () => void fireEvent.change(list(await select("O caminho."), t.bookLanguage), { target: { value: "auto" } }));
    expect(setBookLanguage).toHaveBeenLastCalledWith("b1", null);
  });

  it("greys out what the translator on this computer does not do", async () => {
    const { select } = await open({ translator: "offline" });
    const balloon = await select("The road.");
    expect(disabled(list(balloon, t.translationTarget))).toContain("ja");
    expect(disabled(list(balloon, t.translationTarget))).not.toContain("pt-BR");
    // It is also of the voice and of the dictionaries, so it can always be corrected.
    expect(disabled(list(balloon, t.bookLanguage))).toEqual([]);
  });
});

describe("a translation language other than the one of the menus", () => {
  it("decides also whether a selection translates by itself", async () => {
    const { select } = await open({ language: "es", target: "es" });
    // The same language: nothing opens by itself, and the button is there to open it.
    const balloon = await select("El camino largo.");
    expect(balloon.getByText(t.balloonSameLanguage)).toBeTruthy();
  });
});

describe("listening in the balloon", () => {
  it("says the word in a voice of the language of the book", async () => {
    const { select, last } = await open();
    const balloon = await select("road");
    await act(async () => void fireEvent.click(listen(balloon)));
    expect(last()).toMatchObject({ text: "road", voice: { name: "Ann" } });
  });

  it("says the whole text when there is more than a word", async () => {
    const { select, last } = await open();
    const balloon = await select("One road. Two roads.");
    await act(async () => void fireEvent.click(listen(balloon)));
    expect(last().text).toBe("One road. Two roads.");
  });

  it("stops with the balloon", async () => {
    const { select, synth } = await open();
    const balloon = await select("One road. Two roads.");
    await act(async () => void fireEvent.click(listen(balloon)));
    synth.cancel.mockClear();
    await act(async () => void fireEvent.keyDown(document.body, { key: "Escape" }));
    expect(synth.cancel).toHaveBeenCalled();
  });

  it("asks for the language of the book when nobody knows it", async () => {
    const { select } = await open({ language: null });
    const balloon = await select("Qwerty.");
    expect(balloon.getByTitle(t.speakNeedsLanguage)).toBeTruthy();
  });

  it("stays off, with the reason, without a voice of the language", async () => {
    const { select, said } = await open({ language: "fr" });
    const balloon = await select("La route.");
    expect(listen(balloon).disabled).toBe(true);
    expect(balloon.getByTitle(t.voiceMissing.replace("{language}", "French"))).toBeTruthy();
    expect(said).toHaveLength(0);
  });
});

describe("how a word of another writing is read", () => {
  it("comes with the answer", async () => {
    const { select } = await open({ language: "ja", pronunciation: "Gakkō" });
    const balloon = await select("学校");
    expect(balloon.getByText("Gakkō")).toBeTruthy();
  });
});
