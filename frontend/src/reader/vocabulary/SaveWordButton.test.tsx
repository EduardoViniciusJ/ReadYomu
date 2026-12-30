import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "../../i18n";
import type { NewVocabWord, SavedWord } from "../../vocabulary/contracts";
import type { BookSelection } from "../types";
import { savable } from "./savable";
import { SaveWordButton } from "./SaveWordButton";

afterEach(cleanup);

const t = messages("pt-BR");
const rect = {} as DOMRect;
const place = { segment: 2, offset: 30, anchor: { cfi: "epubcfi(/6/4!/4,/1:0,/1:5)" }, quote: "spice", prefix: "", suffix: "" };
const selection = (fields: Partial<BookSelection>): BookSelection => ({ place, text: "spice", rect, ...fields });

const word: NewVocabWord = { word: "spice", sentence: "They sell spice.", translation: null, place: { segment: 2, offset: 30, anchor: { cfi: place.anchor.cfi } } };

const answer = (status: SavedWord["status"], sentence = word.sentence) => ({ status, word: { sentence } }) as SavedWord;

async function show(saveWord: (word: NewVocabWord, replace: boolean) => Promise<SavedWord>) {
  render(<SaveWordButton word={() => word} saveWord={saveWord} t={t} />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: t.saveWord })));
}

describe("savable", () => {
  it("takes a word or a short expression with its sentence and place", () => {
    const made = savable(selection({ text: " spice ", sentence: () => "They sell spice." }));
    expect(made?.()).toEqual(word);
  });

  it("points at the first line of a PDF selection", () => {
    const parts = [{ page: 4, start: 10, end: 15, rects: [{ x: 0.25, y: 0.5, w: 0.1, h: 0.02 }] }];
    const made = savable(selection({ place: { ...place, segment: 4, offset: 10, anchor: { parts } } }));
    expect(made?.().place).toEqual({ segment: 4, offset: 500, anchor: { page: 4, y: 0.5, x: 0.3 } });
  });

  it("does not offer to save a passage, numbers or text with no place", () => {
    for (const fields of [{ text: "one two three four five six" }, { text: "a".repeat(81) }, { text: "1984" }, { place: null }]) {
      expect(savable(selection(fields))).toBeNull();
    }
  });
});

describe("SaveWordButton", () => {
  it("saves and says so", async () => {
    const saveWord = vi.fn(async () => answer("saved"));
    await show(saveWord);
    expect(saveWord).toHaveBeenCalledWith(word, false);
    expect(screen.getByRole("status").textContent).toBe(t.wordSaved);
  });

  it("says when the word is there with the same sentence", async () => {
    await show(async () => answer("exists"));
    expect(screen.getByRole("status").textContent).toBe(t.wordAlreadySaved);
  });

  it("asks before it replaces the sentence", async () => {
    const saveWord = vi.fn(async (_: NewVocabWord, replace: boolean) => answer(replace ? "replaced" : "exists", "Another one."));
    await show(saveWord);
    expect(saveWord).toHaveBeenCalledTimes(1);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.wordReplaceSentence })));
    expect(saveWord).toHaveBeenLastCalledWith(word, true);
    expect(screen.getByRole("status").textContent).toBe(t.wordSaved);
  });

  it("shows why it failed and lets the user try again", async () => {
    await show(async () => {
      throw { code: "invalid_word" };
    });
    expect(screen.getByRole("alert").textContent).toBe(t.errorInvalidWord);
    expect(screen.getByRole("button", { name: t.saveWord })).toBeTruthy();
  });
});

describe("text as the book has it", () => {
  it("joins a PDF word cut by a hyphen at the end of a line", () => {
    const parts = [{ page: 0, start: 0, end: 9, rects: [{ x: 0, y: 0, w: 0.1, h: 0.02 }] }];
    const made = savable(selection({ text: "exam- ple", place: { ...place, segment: 0, anchor: { parts } } }));
    expect(made?.().word).toBe("example");
  });

  it("does not take characters that do not show for another sentence", async () => {
    const hidden: NewVocabWord = { ...word, sentence: "They\u200B sell\uFEFF spice.\u200E" };
    render(<SaveWordButton word={() => hidden} saveWord={async () => answer("exists")} t={t} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.saveWord })));
    expect(screen.getByRole("status").textContent).toBe(t.wordAlreadySaved);
  });
});
