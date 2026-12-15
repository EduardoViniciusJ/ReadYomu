import { describe, expect, it } from "vitest";
import { offsetOf, rangeAt } from "./textMatch";

const body = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;

describe("offsetOf and rangeAt", () => {
  it("are each other's inverse, in UTF-16 units", () => {
    const page = body("<p>😀 é <b>coração</b></p>\n<p>fim</p>");
    const text = page.textContent ?? "";
    for (const word of ["é", "coração", "fim"]) {
      const start = text.indexOf(word);
      const range = rangeAt(page, start, start + word.length);
      expect(range.toString()).toBe(word);
      expect(offsetOf(page, range.startContainer, range.startOffset)).toBe(start);
    }
  });

  it("stay within the text", () => {
    const page = body("<p>fim</p>");
    expect(rangeAt(page, 99, 120).toString()).toBe("");
    expect(offsetOf(page, page.ownerDocument.documentElement, 0)).toBe(0);
    expect(offsetOf(page, page, page.childNodes.length)).toBe(3);
  });
});
