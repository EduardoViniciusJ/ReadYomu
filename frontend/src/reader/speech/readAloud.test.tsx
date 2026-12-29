import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary, SpeechSettings } from "../../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import { IDLE_MS } from "../bars/barRules";
import { Reader } from "../Reader";
import type { BookViewControls, BookViewProps } from "../types";
import { fakeSpeech, voice } from "./fakeSpeech";
import type { SpokenSentence } from "./types";
import { chooseTool, closeTools, openTools, toolItem } from "../testTools";

afterEach(cleanup);

const t = messages("en");
const book: BookSummary = { id: "b1", title: "The Salt Road", author: null, language: "en-GB", format: "epub", status: "reading", progress: 0, lastOpenedAt: null, importedAt: 0, pageCount: null };

function show(options: { texts?: string[]; engine?: ReturnType<typeof fakeSpeech>; shown?: Partial<BookSummary>; speech?: SpeechSettings; backend?: Backend } = {}) {
  const speech = options.engine ?? fakeSpeech();
  const texts = options.texts ?? ["One.", "Two."];
  const sentences: SpokenSentence[] = texts.map((text) => ({ text, show: vi.fn(), follow: vi.fn() }));
  const clear = vi.fn();
  const open = vi.fn(() => {
    const queue = [...sentences];
    return { next: async () => queue.shift() ?? null, clear };
  });
  const controls = { goLeft: vi.fn(), goRight: vi.fn(), goTo: vi.fn(), goToPage: vi.fn(() => true), goToPlace: vi.fn(), place: () => null, savePosition: async () => {}, show: vi.fn(), clearMark: vi.fn(), clearSelection: vi.fn(), focus: vi.fn(), nextHighlight: () => null, speech: { open } } as BookViewControls;
  let props: BookViewProps | null = null;
  const View = (next: BookViewProps) => {
    props = next;
    return null;
  };
  const views = { epub: View, txt: View, pdf: View };
  const shown = { ...book, ...options.shown };
  const rendered = render(<Reader backend={options.backend ?? sampleBackend(0)} book={shown} language="en" t={t} settings={DEFAULT_READING_SETTINGS} onClose={() => {}} views={views} engine={speech.engine} speech={options.speech} />);
  act(() => props!.onReady([], controls));
  return { ...speech, sentences, clear, open, controls, moveByHand: () => props!.onMoved?.(), unmount: rendered.unmount };
}

const button = (name: string) => screen.getByRole("button", { name });
/** Clicks and lets the next sentence arrive. */
const click = async (name: string) => act(async () => void fireEvent.click(button(name)));
const finish = async (said: { onend?: () => void }) => act(async () => said.onend?.());

describe("reading aloud", () => {
  it("says one sentence after the other, marking each, until the end", async () => {
    const { last, said, sentences, clear } = show();
    await chooseTool(t.readAloud);
    expect(last().text).toBe("One.");
    expect(sentences[0]!.show).toHaveBeenCalled();
    await finish(last());
    expect(last().text).toBe("Two.");
    await finish(last());
    expect(said).toHaveLength(2);
    expect(clear).toHaveBeenCalled();
    expect(button(t.play)).toBeTruthy();
  });

  it("follows the word being said", async () => {
    const { last, sentences } = show();
    await chooseTool(t.readAloud);
    act(() => last().onboundary?.({ charIndex: 2 }));
    expect(sentences[0]!.follow).toHaveBeenCalledWith(2);
  });

  it("pauses and goes on from the same place", async () => {
    const { synth, said } = show();
    await chooseTool(t.readAloud);
    await click(t.pause);
    expect(synth.pause).toHaveBeenCalled();
    synth.resume.mockClear();
    await click(t.play);
    expect(synth.resume).toHaveBeenCalled();
    expect(said).toHaveLength(1);
  });

  it("pauses when the user turns the page, and starts again from the new place", async () => {
    const { synth, said, open, controls, clear } = show();
    await chooseTool(t.readAloud);
    const first = said[0]!;
    await act(async () => void fireEvent.keyDown(window, { key: "ArrowRight" }));
    expect(controls.goRight).toHaveBeenCalled();
    expect(synth.cancel).toHaveBeenCalled();
    expect(clear).toHaveBeenCalled();
    // The cancelled sentence ends late: it must not bring the next one.
    await finish(first);
    expect(said).toHaveLength(1);
    await click(t.play);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("pauses when the user moves on the page itself, as with a click on its sides", async () => {
    const { synth, moveByHand } = show();
    await chooseTool(t.readAloud);
    await act(async () => moveByHand());
    expect(synth.cancel).toHaveBeenCalled();
    expect(button(t.play)).toBeTruthy();
  });

  it("offers only the voices on this computer that speak the book's language", async () => {
    show({ engine: fakeSpeech([voice("Ann", "en-US"), voice("Cid", "en-GB"), voice("Bia", "pt-BR"), voice("Cloud", "en-US", { localService: false })]) });
    await chooseTool(t.readAloud);
    const options = Array.from(screen.getByRole("combobox", { name: t.voice }).querySelectorAll("option"), (option) => option.value);
    expect(options).toEqual(["Ann", "Cid"]);
  });

  it("says the sentence again with a new voice or speed, and saves the choice", async () => {
    const backend = sampleBackend(0);
    const save = vi.spyOn(backend, "setSpeechSettings");
    const { last, said } = show({ backend, shown: { language: "en" }, engine: fakeSpeech([voice("Ann", "en-US"), voice("Cid", "en-GB")]) });
    await chooseTool(t.readAloud);
    await act(async () => void fireEvent.change(screen.getByRole("combobox", { name: t.speed }), { target: { value: "150" } }));
    expect(last()).toMatchObject({ text: "One.", rate: 1.5 });
    await act(async () => void fireEvent.change(screen.getByRole("combobox", { name: t.voice }), { target: { value: "Cid" } }));
    expect(last().voice?.name).toBe("Cid");
    expect(said).toHaveLength(3);
    expect(save).toHaveBeenLastCalledWith({ rate: 150, voices: { en: "Cid" } });
  });

  it("starts with the saved voice and speed", async () => {
    const { last } = show({ shown: { language: "en" }, engine: fakeSpeech([voice("Ann", "en-US"), voice("Cid", "en-GB")]), speech: { rate: 200, voices: { en: "Cid" } } });
    await chooseTool(t.readAloud);
    expect(last()).toMatchObject({ rate: 2 });
    expect(last().voice?.name).toBe("Cid");
  });

  it("says in the menu that there is no voice for the book's language, and how to get one", async () => {
    const { said, open } = show({ shown: { language: "fr" } });
    await openTools();
    expect(toolItem(t.readAloud).getAttribute("aria-description")).toContain("French");
    expect(toolItem(t.readAloud).textContent).toContain("French");
    await closeTools();
    await chooseTool(t.readAloud);
    expect(screen.getByRole("region", { name: t.readAloud }).textContent).toContain("French");
    expect(screen.queryByRole("button", { name: t.play })).toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(said).toHaveLength(0);
  });

  it("offers every local voice when the book does not say its language", async () => {
    show({ shown: { language: null } });
    await chooseTool(t.readAloud);
    expect(screen.getByRole("combobox", { name: t.voice }).querySelectorAll("option")).toHaveLength(2);
  });

  it("says when there is nothing to read", async () => {
    show({ texts: [] });
    await chooseTool(t.readAloud);
    expect(screen.getByRole("status").textContent).toBe(t.nothingToRead);
  });

  it("stops talking when the bar, or the reader, closes", async () => {
    const { synth, unmount } = show();
    await chooseTool(t.readAloud);
    await act(async () => void fireEvent.keyDown(window, { key: "Escape" }));
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("region", { name: t.readAloud })).toBeNull();
    await chooseTool(t.readAloud);
    unmount();
    expect(synth.cancel).toHaveBeenCalledTimes(2);
  });
});

describe("the voice of the book's language", () => {
  const voices = () => fakeSpeech([voice("Ann", "en-US", { default: true }), voice("Bia", "pt-BR")]);
  const answering = (language: Promise<string | null>) => {
    const backend = sampleBackend(0);
    const ask = vi.spyOn(backend, "getBookLanguage").mockReturnValue(language);
    // The book of these tests is not one of the sample's.
    vi.spyOn(backend, "setBookLanguage").mockImplementation(async (_, chosen) => chosen);
    return { backend, ask };
  };
  const chooser = () => screen.getByRole("combobox", { name: t.bookLanguage }) as HTMLSelectElement;
  const labels = (name: string) => Array.from(screen.getByRole("combobox", { name }).querySelectorAll("option"), (option) => option.textContent);
  const pdf = { language: null, format: "pdf" as const };

  it("is the one of the text, for a book that declares none", async () => {
    const { backend, ask } = answering(Promise.resolve("pt"));
    const { last } = show({ backend, shown: pdf, engine: voices() });
    await chooseTool(t.readAloud);
    expect(ask).toHaveBeenCalledWith("b1");
    expect(last().voice?.name).toBe("Bia");
    expect(chooser().value).toBe("pt");
  });

  it("is waited for when playing is asked before it is known", async () => {
    let answer: (language: string) => void = () => {};
    const { backend } = answering(new Promise((resolve) => (answer = resolve)));
    const { said, last } = show({ backend, shown: pdf, engine: voices() });
    await chooseTool(t.readAloud);
    expect(said).toHaveLength(0);
    await act(async () => answer("pt"));
    expect(said).toHaveLength(1);
    expect(last().voice?.name).toBe("Bia");
  });

  it("does not start if the bar closed while waiting", async () => {
    let answer: (language: string) => void = () => {};
    const { backend } = answering(new Promise((resolve) => (answer = resolve)));
    const { said } = show({ backend, shown: pdf, engine: voices() });
    await chooseTool(t.readAloud);
    await click(t.close);
    await act(async () => answer("pt"));
    expect(said).toHaveLength(0);
  });

  it("is the one the file declares when the question fails", async () => {
    const backend = sampleBackend(0);
    vi.spyOn(backend, "getBookLanguage").mockRejectedValue({ code: "database_unavailable" });
    const { last } = show({ backend, shown: { language: "pt-BR" }, engine: voices() });
    await chooseTool(t.readAloud);
    expect(last().voice?.name).toBe("Bia");
  });

  it("can be corrected, even when there is no voice for the one found", async () => {
    const { backend } = answering(Promise.resolve("fr"));
    const save = vi.spyOn(backend, "setSpeechSettings");
    const { last, said } = show({ backend, shown: pdf, engine: voices() });
    await chooseTool(t.readAloud);
    expect(said).toHaveLength(0);
    // The first one goes back to the language of the text: the correction is saved now.
    expect(labels(t.bookLanguage)).toEqual([t.automaticLanguage, ...["French", "English", "Portuguese"].sort()]);
    await act(async () => void fireEvent.change(chooser(), { target: { value: "pt" } }));
    await click(t.play);
    expect(last().voice?.name).toBe("Bia");
    await act(async () => void fireEvent.change(screen.getByRole("combobox", { name: t.speed }), { target: { value: "150" } }));
    expect(save).toHaveBeenLastCalledWith({ rate: 150, voices: {} });
  });

  it("says the gender of the voices the system knows, and only of those", async () => {
    const backend = sampleBackend(0);
    vi.spyOn(backend, "getVoiceGenders").mockResolvedValue({ Ann: "female" });
    show({ backend, shown: { language: null, id: "unknown" }, engine: voices() });
    await chooseTool(t.readAloud);
    expect(labels(t.voice)).toEqual([`Ann (en-US) · ${t.female}`, "Bia (pt-BR)"]);
  });
});

describe("the bars while a book is read aloud", () => {
  const area = () => document.querySelector("[data-bars]") as HTMLElement;
  const isHidden = () => area().hasAttribute("data-bars-hidden");
  const pass = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
  afterEach(() => void vi.useRealTimers());

  it("hide with the others while it reads, and stay when it is paused", async () => {
    vi.useFakeTimers();
    show();
    await chooseTool(t.readAloud);
    expect(screen.getByRole("region", { name: t.readAloud }).closest("[data-bar]")).toBeTruthy();
    await pass(IDLE_MS);
    expect(isHidden()).toBe(true);
    await click(t.pause);
    expect(isHidden()).toBe(false);
    await pass(IDLE_MS * 5);
    expect(isHidden()).toBe(false);
    await click(t.play);
    await pass(IDLE_MS);
    expect(isHidden()).toBe(true);
  });

  it("do not move with the sentences that turn the page by themselves", async () => {
    vi.useFakeTimers();
    const { last } = show();
    await chooseTool(t.readAloud);
    expect(isHidden()).toBe(false);
    await finish(last());
    expect(isHidden()).toBe(false);
    await pass(IDLE_MS);
    await finish(last());
    // At the end it waits for the user.
    expect(isHidden()).toBe(false);
  });
});
