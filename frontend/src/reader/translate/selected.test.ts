import { describe, expect, it } from "vitest";
import type { BookSelection } from "../types";
import { isSameLanguage, selectedText, translatesItself } from "./selected";

const selection = (text: string, more: Partial<BookSelection> = {}): BookSelection => ({ place: null, text, rect: new DOMRect(), ...more });

describe("selectedText", () => {
  it("takes a word alone, with the sentence around it", () => {
    expect(selectedText(selection("road", { sentence: () => "One road." }), "en")).toEqual({ sentences: ["One road."], word: "road" });
    // Out of the text of the page.
    expect(selectedText(selection("road", { sentence: () => "" }), "en")).toEqual({ sentences: ["road"], word: "road" });
  });

  it("cuts a passage in sentences", () => {
    expect(selectedText(selection("Mr. Smith left. He ran."), "en")).toEqual({ sentences: ["Mr. Smith left.", "He ran."], word: null });
    expect(selectedText(selection("look up", { sentence: () => "I look up." }), "en")).toEqual({ sentences: ["look up"], word: null });
    expect(selectedText(selection("a high- way", { lines: "a high-\nway" }), "en").sentences).toEqual(["a highway"]);
  });
});

describe("isSameLanguage", () => {
  it("tells the two writings of Chinese apart", () => {
    expect(isSameLanguage("zh", "zh-TW")).toBe(false);
    expect(isSameLanguage("zh-TW", "zh-CN")).toBe(false);
    expect(isSameLanguage("zh", "zh-CN")).toBe(true);
    expect(isSameLanguage("zh-Hant", "zh-TW")).toBe(true);
    expect(isSameLanguage("pt", "pt-BR")).toBe(true);
  });
});

describe("translatesItself", () => {
  const asked = { hover: true, from: "en" as string | null, to: "pt-BR" };

  it("shows for a word or a passage", () => {
    expect(translatesItself(selection("road"), asked)).toBe(true);
    expect(translatesItself(selection("One road. Two roads."), asked)).toBe(true);
    expect(translatesItself(selection("One road."), { ...asked, from: null })).toBe(true);
  });

  it("waits for the button when turned off or in a book already in the language", () => {
    expect(translatesItself(selection("One road."), { ...asked, hover: false })).toBe(false);
    expect(translatesItself(selection("Uma estrada."), { ...asked, from: "pt" })).toBe(false);
  });

  it("does not start what is too long or has nothing to translate", () => {
    const sentence = `${"a".repeat(98)}. `;
    expect(translatesItself(selection(sentence.repeat(29)), asked)).toBe(true);
    expect(translatesItself(selection(sentence.repeat(31)), asked)).toBe(false);
    expect(translatesItself(selection("* * *"), asked)).toBe(false);
    expect(translatesItself(selection(""), asked)).toBe(false);
  });
});
