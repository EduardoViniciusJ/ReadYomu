import { describe, expect, it } from "vitest";
import { guided, MAX_WORD_LETTERS, wordsOf } from "./words";

const shown = (sentence: string) => wordsOf(sentence).map(({ text }) => text);

describe("wordsOf", () => {
  it("keeps the punctuation with its word", () => {
    expect(shown("Olá, disse ele: “vamos”.")).toEqual(["Olá,", "disse", "ele:", "“vamos”."]);
  });

  it("knows where each word is in the sentence", () => {
    const sentence = "— Olá, casa—outra e fim.";
    const words = wordsOf(sentence);
    expect(words.length).toBeGreaterThan(0);
    for (const { text, start, end } of words) expect(sentence.slice(start, end)).toBe(text);
  });

  it("shows a dash alone with the word after it, or before it at the end", () => {
    expect(shown("— Olá, disse ele.")).toEqual(["— Olá,", "disse", "ele."]);
    expect(shown("He went — slowly — home.")).toEqual(["He", "went", "— slowly", "— home."]);
    expect(shown("Wait —")).toEqual(["Wait —"]);
  });

  it("splits two words joined by a long dash, and no other", () => {
    expect(shown("casa—outra")).toEqual(["casa—", "outra"]);
    expect(shown("guarda-chuva 1914–1918 d'água")).toEqual(["guarda-chuva", "1914–1918", "d'água"]);
  });

  it("cuts a word too long to fit, never inside a letter", () => {
    const long = wordsOf("a".repeat(70)).map(({ text }) => text.length);
    expect(long).toEqual([MAX_WORD_LETTERS, MAX_WORD_LETTERS, 10]);
    // Each letter here is two units: the "e" and its accent.
    expect(wordsOf("e\u0301".repeat(40)).map(({ text }) => text.length)).toEqual([60, 20]);
  });

  it("shows signs alone, and nothing for an empty sentence", () => {
    expect(shown("***")).toEqual(["***"]);
    expect(shown("")).toEqual([]);
  });
});

describe("guided", () => {
  it.each([
    ["a", "", "a", ""],
    ["casa", "c", "a", "sa"],
    ["leitura", "le", "i", "tura"],
    ["compreensão", "com", "p", "reensão"],
    ["responsabilidade", "resp", "o", "nsabilidade"],
  ])("guides %s by a letter a little before its middle", (word, before, letter, after) => {
    expect(guided(word)).toEqual({ before, letter, after });
  });

  it.each([
    [5, 2],
    [6, 3],
    [9, 3],
    [10, 4],
    [13, 4],
    [14, 5],
    [30, 5],
  ])("in a word of %i letters, it is the letter %i", (length, place) => {
    expect(guided("n".repeat(length)).before).toHaveLength(place - 1);
  });

  it("counts only letters and digits", () => {
    expect(guided("“casa”,")).toEqual({ before: "“c", letter: "a", after: "sa”," });
    expect(guided("— Olá,")).toEqual({ before: "— O", letter: "l", after: "á," });
    expect(guided("d'água")).toEqual({ before: "d'", letter: "á", after: "gua" });
    expect(guided("1914")).toEqual({ before: "1", letter: "9", after: "14" });
  });

  it("never splits a letter from its accent", () => {
    expect(guided("e\u0301")).toEqual({ before: "", letter: "e\u0301", after: "" });
    expect(guided("pe\u0301s")).toEqual({ before: "p", letter: "e\u0301", after: "s" });
  });

  it("takes the first sign of a word without letters", () => {
    expect(guided("***")).toEqual({ before: "", letter: "*", after: "**" });
    expect(guided("👩‍💻!")).toEqual({ before: "", letter: "👩‍💻", after: "!" });
  });
});
