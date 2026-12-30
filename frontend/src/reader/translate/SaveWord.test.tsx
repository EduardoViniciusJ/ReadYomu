import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { messages } from "../../i18n";
import type { WordSenses } from "../../translation/contracts";
import type { SaveWord as Save } from "../vocabulary/useSaveWord";
import { SaveWord } from "./SaveWord";

afterEach(cleanup);
const t = messages("en");
const place = { segment: 2, offset: 40, anchor: { cfi: "epubcfi(/6/4)" } };
const sense = (text: string) => ({ text, hint: null, region: null });
const senses = (chosen: WordSenses["chosen"]): WordSenses => ({ word: "road", base: null, credit: { name: "x", license: null, url: null }, entries: [{ pos: "noun", ipa: null, note: null, senses: [sense("rua"), sense("estrada")] }], chosen });

function show(found: WordSenses[], alone: string | null = null, saveWord = vi.fn<Save>(async () => ({ status: "saved" }) as Awaited<ReturnType<Save>>), at: typeof place | null = place) {
  render(<SaveWord word="road" sentence="One road." found={found} alone={alone} place={() => at} saveWord={saveWord} t={t} />);
  return saveWord;
}
const save = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: t.saveWord })));

it("saves the word with its sentence, place and the sense in evidence", async () => {
  for (const [found, translation] of [[[senses({ entry: 0, sense: 1 })], "estrada"], [[senses(null)], "rua"], [[senses(null), senses({ entry: 0, sense: 1 })], "estrada"], [[], null]] as [WordSenses[], string | null][]) {
    const saveWord = show(found);
    await save();
    expect(saveWord).toHaveBeenCalledExactlyOnceWith({ word: "road", sentence: "One road.", translation, place }, false);
    expect(screen.getByRole("status").textContent).toBe(t.wordSaved);
    cleanup();
  }
});

it("saves the translation of the word when nobody has its senses", async () => {
  const saveWord = show([], "estrada");
  await save();
  expect(saveWord.mock.calls[0]?.[0].translation).toBe("estrada");
});

it("says why it was not saved", async () => {
  show([], null, vi.fn(async () => Promise.reject({ code: "database_unavailable" })));
  await save();
  expect(screen.getByRole("alert").textContent).not.toBe("");
});

it("has no button where the book cannot tell the place", () => {
  show([], null, undefined, null);
  expect(screen.queryByRole("button")).toBeNull();
});
