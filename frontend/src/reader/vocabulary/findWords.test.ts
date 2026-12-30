import { afterEach, describe, expect, it } from "vitest";
import { findWords } from "./findWords";

afterEach(() => {
  document.body.innerHTML = "";
});

function found(html: string, words: string[]) {
  document.body.innerHTML = html;
  return findWords(document.body, words).map(({ word, range }) => [word, range.toString()]);
}

describe("findWords", () => {
  it("finds whole words whatever their capitals", () => {
    expect(found("<p>Spice, spices and allspice. SPICE! Spice-trade.</p>", ["spice"])).toEqual([
      ["spice", "Spice"],
      ["spice", "SPICE"],
    ]);
  });

  it("goes over inline elements and line breaks", () => {
    expect(found("<p>A <em>spi</em>ce</p><span>mé-</span><br><span>lange</span>", ["spice", "mélange"])).toEqual([
      ["spice", "spice"],
      ["mélange", "mé-lange"],
    ]);
  });

  it("takes an expression before a word inside it, and symbols as they are", () => {
    expect(found("<p>An ice cream in C++ (not C).</p>", ["ice", "ice cream", "C++"])).toEqual([
      ["ice cream", "ice cream"],
      ["C++", "C++"],
    ]);
  });

  it("finds nothing without words, and not across paragraphs", () => {
    expect(found("<p>spice</p>", [])).toEqual([]);
    expect(found("<p>ice</p><p>cream</p>", ["ice cream"])).toEqual([]);
  });
});

describe("findWords with apostrophes", () => {
  it("does not mark the start of a contraction", () => {
    expect(found("<p>I can't, don’t. You can.</p>", ["can", "don"])).toEqual([["can", "can"]]);
  });

  it("marks a word after an elision or before a possessive", () => {
    expect(found("<p>L'année du spice's trade.</p>", ["année", "spice"])).toEqual([
      ["année", "année"],
      ["spice", "spice"],
    ]);
  });
});
