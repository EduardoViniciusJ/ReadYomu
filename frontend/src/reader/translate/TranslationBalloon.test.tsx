import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppSnapshot } from "../../contracts";
import { type MessageKey, messages } from "../../i18n";
import type { WordSenses } from "../../translation/contracts";
import { TranslationBalloon } from "./TranslationBalloon";
import type { Answer } from "./useAnswer";

afterEach(cleanup);
const t = messages("en");
const RECT = new DOMRect();
const SENSES: WordSenses = {
  word: "road",
  base: null,
  credit: { name: "x", license: null, url: null },
  entries: [{ pos: "noun", ipa: null, note: null, senses: [{ text: "estrada", hint: null, region: null }] }],
  chosen: null,
};

async function show(answer: Partial<Answer>, { sameLanguage = false, onlineNoticeSeen = true, found = [] as WordSenses[], save = null as ReactNode } = {}) {
  const calls = { onStay: vi.fn(), onOut: vi.fn(), onClose: vi.fn(), onPackage: vi.fn(), onOpenLink: vi.fn() };
  const retry = vi.fn();
  const full: Answer = { text: "", pending: false, error: null, translator: null, skipped: [], retry, ...answer };
  const backend = {
    listTranslators: async () => (["offline", "google", "bing"] as const).map((id) => ({ id, state: "ready" as const, from: [], to: [], detects: false })),
    setTranslator: vi.fn(async () => ({}) as AppSnapshot),
  };
  function Host() {
    const [asking, onAsking] = useState(false);
    return (
      <TranslationBalloon answer={full} found={found} sameLanguage={sameLanguage} rect={RECT} to="pt-BR" backend={backend} saved={{ translator: "offline", onlineNoticeSeen, hover: true }} save={save} asking={asking} onAsking={onAsking} t={t} {...calls} />
    );
  }
  render(<Host />);
  await act(async () => {});
  return { ...calls, retry, balloon: screen.getByRole("dialog", { name: t.translation }), list: () => screen.getByRole("combobox"), enter: () => fireEvent.mouseMove(screen.getByRole("dialog", { name: t.translation })) };
}

const failed = (code: string) => ({ translator: "google" as const, code });

describe("TranslationBalloon", () => {
  it.each<[string, Partial<Answer>, MessageKey[], MessageKey | null]>([
    ["waiting", { pending: true }, ["translating"], null],
    ["no internet", { text: "Oi.", translator: "offline", skipped: [failed("translator_unavailable")] }, ["balloonNoInternet"], null],
    ["a service that refused", { text: "Oi.", translator: "offline", skipped: [failed("translator_blocked")] }, ["balloonOnlineFailed"], null],
    ["no internet and no package", { error: "translator_unavailable" }, ["errorTranslatorUnavailable"], "updateRetry"],
    ["no package", { error: "translation_model_missing" }, ["balloonNeedsPackage"], "balloonDownload"],
    ["languages it does not have", { error: "translation_unsupported_pair" }, ["errorTranslationPair"], null],
    ["a text too long", { error: "translation_too_long" }, ["errorTranslationTooLong"], null],
    ["anything else", { error: "unexpected" }, ["balloonFailed"], "updateRetry"],
  ])("explains %s", async (_name, answer, texts, action) => {
    const { balloon, enter } = await show(answer);
    for (const text of texts) expect(balloon.textContent).toContain(t[text]);
    expect(screen.queryAllByRole("button").map(({ textContent }) => textContent)).toEqual(action ? [t[action]] : []);
    enter();
    // Whatever happens, another translator can be chosen.
    expect(screen.getByRole("combobox", { name: t.translator })).toBeTruthy();
  });

  it("shows the sentence at once, and the senses when they come", async () => {
    const { balloon } = await show({ text: "Uma estrada.", translator: "google" });
    expect(balloon.textContent).toContain("Uma estrada.");
    expect(balloon.querySelector("dl")).toBeNull();
    cleanup();
    const later = await show({ text: "Uma estrada.", translator: "google" }, { found: [SENSES] });
    expect(later.balloon.querySelector("dl")?.textContent).toBe("noun: estrada");
  });

  it("shows who translates and the button that keeps the word only to who comes to it", async () => {
    const { balloon, enter } = await show({ translator: "google" }, { found: [SENSES], save: <button type="button">keep</button> });
    const controls = () => [screen.queryByRole("combobox"), screen.queryByRole("button", { name: "keep" })].filter(Boolean).length;
    expect(controls()).toBe(0);
    expect(balloon.textContent).toContain(t.sensesFrom);
    enter();
    expect(controls()).toBe(2);
    fireEvent.mouseLeave(balloon);
    expect(controls()).toBe(0);
  });

  it("does not take growing under a still mouse for the mouse coming", async () => {
    const { balloon, onStay, onOut } = await show({ text: "Oi." });
    fireEvent.mouseEnter(balloon);
    expect(screen.queryByRole("combobox")).toBeNull();
    // Back in its place, it is not left either: that would close it.
    fireEvent.mouseLeave(balloon);
    expect(onOut).not.toHaveBeenCalled();
    expect(onStay).not.toHaveBeenCalled();
  });

  it("writes the translation as text, never as markup", async () => {
    const { balloon } = await show({ text: "<img src=x>" });
    expect(balloon.querySelector("img")).toBeNull();
    expect(balloon.textContent).toContain("<img src=x>");
  });

  it("tries again and goes to the package", async () => {
    const { retry } = await show({ error: "translation_failed" });
    fireEvent.click(screen.getByRole("button", { name: t.updateRetry }));
    expect(retry).toHaveBeenCalledOnce();
    cleanup();
    const { onPackage } = await show({ error: "translation_model_missing" });
    fireEvent.click(screen.getByRole("button", { name: t.balloonDownload }));
    expect(onPackage).toHaveBeenCalledOnce();
  });

  it("says that the text is already in the language, with nothing to choose", async () => {
    const { balloon, enter } = await show({}, { sameLanguage: true });
    enter();
    expect(balloon.textContent).toContain(t.balloonSameLanguage);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("closes with Escape and does not take the focus", async () => {
    const { onClose, balloon } = await show({ text: "Oi." });
    expect(balloon.contains(document.activeElement)).toBe(false);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("stays when the mouse comes back after a list kept it", async () => {
    const { balloon, list, onStay } = await show({ text: "Oi." });
    fireEvent.mouseMove(balloon);
    act(() => list().focus());
    fireEvent.mouseLeave(balloon);
    act(() => list().blur());
    onStay.mockClear();
    // The close that leaving the text started has to be cancelled.
    fireEvent.mouseMove(balloon);
    expect(onStay).toHaveBeenCalled();
  });

  it("stays while the user chooses in the list, and closes when the mouse only leaves", async () => {
    const { balloon, list, onStay, onOut } = await show({ text: "Oi." });
    fireEvent.mouseMove(balloon);
    expect(onStay).toHaveBeenCalled();
    fireEvent.mouseLeave(balloon);
    expect(onOut).toHaveBeenCalledOnce();
    fireEvent.mouseMove(balloon);
    act(() => list().focus());
    fireEvent.mouseLeave(balloon);
    expect(onOut).toHaveBeenCalledOnce();
    // The list is still open.
    expect(list()).toBeTruthy();
  });

  it("gives the arrows back to the book after a choice", async () => {
    const { list, enter } = await show({ text: "Oi." });
    enter();
    act(() => list().focus());
    await act(async () => void fireEvent.change(list(), { target: { value: "google" } }));
    expect(document.activeElement).toBe(document.body);
  });

  it("stays under the notice of the first online translator", async () => {
    const { list, onClose, enter } = await show({ text: "Oi." }, { onlineNoticeSeen: false });
    enter();
    fireEvent.change(list(), { target: { value: "google" } });
    const dialog = screen.getByRole("alertdialog");
    act(() => void window.dispatchEvent(new Event("blur")));
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("dialog", { name: t.translation })).toBeTruthy();
  });
});
