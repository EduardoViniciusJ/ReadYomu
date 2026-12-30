import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Backend, BookSummary } from "../../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import type { TranslationSettings } from "../../translation/contracts";
import { Reader } from "../Reader";
import { chooseTool } from "../testTools";
import type { BookViewControls, BookViewProps } from "../types";
import { fakeSpeech, voice } from "./fakeSpeech";

afterEach(cleanup);

const t = messages("en");
const book: BookSummary = { id: "b1", title: "The Salt Road", author: null, language: "en", format: "epub", status: "reading", progress: 0, lastOpenedAt: null, importedAt: 0, pageCount: null };

/** A backend that keeps the correction, as the app does. */
function keeping() {
  let chosen: string | null = null;
  const setBookLanguage = vi.fn(async (_: string, language: string | null) => {
    chosen = language;
    return chosen ?? "en";
  });
  const backend: Backend = { ...sampleBackend(0), getBookLanguage: async () => chosen ?? "en", setBookLanguage };
  return { backend, setBookLanguage };
}

async function open(backend: Backend, translation?: TranslationSettings) {
  const controls = { focus: vi.fn(), clearSelection: vi.fn(), place: () => null, savePosition: async () => {}, clearMark: vi.fn(), speech: { open: () => ({ next: async () => null, clear: vi.fn() }) } } as unknown as BookViewControls;
  let props: BookViewProps | null = null;
  const View = (next: BookViewProps) => {
    props = next;
    return null;
  };
  const speech = fakeSpeech([voice("Ann", "en-US", { default: true }), voice("Bia", "pt-BR")]);
  render(<Reader backend={backend} book={book} language="en" t={t} settings={DEFAULT_READING_SETTINGS} onClose={() => {}} views={{ epub: View, txt: View, pdf: View }} engine={speech.engine} translation={translation} />);
  const view = () => props as unknown as BookViewProps;
  await act(async () => view().onReady([], controls));
  return { view };
}

const chooser = () => screen.getByRole("combobox", { name: t.bookLanguage }) as HTMLSelectElement;
const choose = (value: string) => act(async () => void fireEvent.change(chooser(), { target: { value } }));

it("keeps the corrected language of the book, also when it is opened again", async () => {
  const { backend, setBookLanguage } = keeping();
  await open(backend);
  await chooseTool(t.readAloud);
  await choose("pt");
  expect(setBookLanguage).toHaveBeenLastCalledWith("b1", "pt");
  cleanup();
  await open(backend);
  await chooseTool(t.readAloud);
  expect(chooser().value).toBe("pt");
});

it("goes back to the language of the text", async () => {
  const { backend, setBookLanguage } = keeping();
  await open(backend);
  await chooseTool(t.readAloud);
  await choose("pt");
  await choose("auto");
  expect(setBookLanguage).toHaveBeenLastCalledWith("b1", null);
  expect(chooser().value).toBe("en");
});

it("translates to the chosen language", async () => {
  const { backend } = keeping();
  const translate = vi.spyOn(backend, "translate");
  const { view } = await open(backend, { translator: "google", onlineNoticeSeen: true, hover: true, target: "ja" });
  await act(async () => view().onSelection({ place: null, text: "The road.", rect: new DOMRect() }));
  // It translates by itself, after a moment.
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 300))));
  expect(translate).toHaveBeenCalledWith(expect.objectContaining({ from: "en", to: "ja" }));
});
