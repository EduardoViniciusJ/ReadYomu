import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sampleVocabulary } from "../dev/sampleVocabulary";
import { messages } from "../i18n";
import type { VocabularyStore, VocabWord } from "./contracts";
import { VocabularyPage } from "./VocabularyPage";

afterEach(cleanup);

const t = messages("pt-BR");

const word = (name: string, fields: Partial<VocabWord> = {}): VocabWord => ({
  id: name,
  word: name,
  language: "en",
  translation: "",
  toLanguage: "pt-BR",
  sentence: `A sentence with ${name}.`,
  bookId: "dune",
  bookTitle: "Dune",
  segment: 1,
  offset: 4,
  anchor: { cfi: "epubcfi(/6/4!/4/2)" },
  learned: false,
  createdAt: 0,
  updatedAt: 0,
  ...fields,
});

const saved = () => [
  word("spice", { translation: "especiaria" }),
  word("worm", { learned: true }),
  word("année", { language: "fr", bookId: null, bookTitle: "Le Désert", sentence: "" }),
];

async function show(words = saved(), overrides: Partial<VocabularyStore> = {}, onGo = vi.fn()) {
  const backend = { ...sampleVocabulary(() => undefined, words), ...overrides };
  await act(async () => {
    render(<VocabularyPage backend={backend} onGo={onGo} error={null} language="pt-BR" t={t} />);
  });
  return onGo;
}

// `hidden`: behind a dialog the list is not told to screen readers.
const rows = () => screen.queryAllByRole("listitem", { hidden: true }).map((row) => row.getAttribute("aria-label"));
const row = (name: string) => within(screen.getByRole("listitem", { name }));
const press = async (name: string, button: string) => act(async () => fireEvent.click(row(name).getByRole("button", { name: button })));
const choose = (label: string, value: string) => fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value } });

describe("VocabularyPage", () => {
  it("says how to save when there is no word", async () => {
    await show([]);
    expect(screen.getByText(t.vocabularyEmpty)).toBeTruthy();
  });

  it("searches without accents and filters by book, language and status", async () => {
    await show();
    expect(rows()).toEqual(["spice", "worm", "année"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ANNEE" } });
    expect(rows()).toEqual(["année"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "especiaria" } });
    expect(rows()).toEqual(["spice"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    choose(t.vocabularyBook, "Dune");
    choose(t.vocabularyStatus, "learned");
    expect(rows()).toEqual(["worm"]);
    choose(t.filterLanguage, "fr");
    expect(screen.getByText(t.vocabularyNoneFound)).toBeTruthy();
  });

  it("corrects the translation and the sentence", async () => {
    await show();
    await press("spice", t.wordEdit);
    fireEvent.change(row("spice").getByRole("textbox", { name: t.wordTranslationField }), { target: { value: "tempero" } });
    fireEvent.change(row("spice").getByRole("textbox", { name: t.wordSentenceField }), { target: { value: "Another one." } });
    await press("spice", t.save);
    expect(row("spice").getByText("tempero")).toBeTruthy();
    expect(row("spice").getByText("Another one.")).toBeTruthy();
  });

  it("keeps the form open and says why when it is not saved", async () => {
    await show(saved(), { updateWord: async () => Promise.reject({ code: "word_sentence_too_long" }) });
    await press("spice", t.wordEdit);
    await press("spice", t.save);
    expect(screen.getByRole("alert").textContent).toBe(t.errorWordSentenceTooLong);
    expect(row("spice").getByRole("textbox", { name: t.wordSentenceField })).toBeTruthy();
  });

  it("marks a word as learned and back", async () => {
    await show();
    await press("spice", t.wordLearn);
    await press("spice", t.wordStudyAgain);
    expect(row("spice").getByRole("button", { name: t.wordLearn })).toBeTruthy();
  });

  it("asks before deleting", async () => {
    await show();
    await press("spice", t.delete);
    expect(rows()).toContain("spice");
    await act(async () => fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: t.delete })));
    expect(rows()).toEqual(["worm", "année"]);
  });

  it("goes to the passage only of a book that is still there", async () => {
    const onGo = await show();
    expect(row("année").queryByRole("button", { name: t.goToPassage })).toBeNull();
    await press("spice", t.goToPassage);
    expect(onGo).toHaveBeenCalledWith(expect.objectContaining({ word: "spice" }));
  });

  it("drops a filter whose last word was deleted", async () => {
    await show();
    choose(t.vocabularyBook, "Le Désert");
    await press("année", t.delete);
    await act(async () => fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: t.delete })));
    expect(rows()).toEqual(["spice", "worm"]);
  });
});
