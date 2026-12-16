import { describe, expect, it } from "vitest";
import { textPlaces } from "./places";
import { decodeText, type Paragraph, paragraphsOf, sectionHtml, sectionsOf } from "./text";

const paragraph = (text: string): Paragraph => ({ text, source: text, start: 0 });
const textsOf = (paragraphs: Paragraph[]) => paragraphs.map(({ text }) => text);
const bytes = (...values: number[]) => new Uint8Array(values).buffer;

describe("decodeText", () => {
  it("reads UTF-8 and drops the BOM", () => {
    expect(decodeText(new TextEncoder().encode("\uFEFFAção").buffer)).toBe("Ação");
  });

  it("reads UTF-16 with a BOM", () => {
    expect(decodeText(bytes(0xff, 0xfe, 0x41, 0x00, 0xe7, 0x00))).toBe("Aç");
    expect(decodeText(bytes(0xfe, 0xff, 0x00, 0x41, 0x00, 0xe7))).toBe("Aç");
  });

  it("reads UTF-16 without a BOM and keeps a bad UTF-8 file with a BOM as UTF-8, like Rust", () => {
    // Not valid UTF-8 (0xe7), with a zero in every other byte.
    expect(decodeText(bytes(0x41, 0, 0xe7, 0, 0x61, 0))).toBe("Aça");
    expect(decodeText(bytes(0, 0x41, 0, 0xe7, 0, 0x61))).toBe("Aça");
    expect(decodeText(bytes(0xef, 0xbb, 0xbf, 0x41, 0xe7))).toBe("A\uFFFD");
  });

  it("falls back to Windows-1252 when the bytes are not UTF-8", () => {
    expect(decodeText(bytes(0x41, 0xe7, 0xe3, 0x6f, 0x93, 0x94))).toBe("Ação\u201C\u201D");
  });
});

describe("paragraphsOf", () => {
  it("splits by blank lines and joins wrapped lines", () => {
    expect(textsOf(paragraphsOf("First line\nstill first.\n\n\r\nSecond.\r\n  \nThird"))).toEqual(["First line still first.", "Second.", "Third"]);
  });

  it("uses one paragraph per line when there are no blank lines", () => {
    expect(textsOf(paragraphsOf("One\r\nTwo\nThree\n"))).toEqual(["One", "Two", "Three"]);
  });

  it("has no paragraphs for an empty text", () => {
    expect(textsOf(paragraphsOf(" \n\n "))).toEqual([]);
  });
});

describe("sectionsOf", () => {
  it("groups paragraphs up to the size and never splits one", () => {
    const sections = sectionsOf(["aaaa", "bbbb", "cccccccccc", "d"].map(paragraph), 8);
    expect(sections.map(textsOf)).toEqual([["aaaa", "bbbb"], ["cccccccccc"], ["d"]]);
  });

  it("always has a section, even for an empty text", () => {
    expect(sectionsOf([], 8)).toEqual([[]]);
  });
});

describe("sectionHtml", () => {
  it("puts each paragraph in a <p> as text, so markup in a TXT is only shown", () => {
    const html = sectionHtml(["<script>parent.hacked = 1</script>", "Tom & Jerry <b>"].map(paragraph), "A <title>", "en");
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelectorAll("script, b").length).toBe(0);
    expect(Array.from(doc.querySelectorAll("body > p"), (p) => p.textContent)).toEqual([
      "<script>parent.hacked = 1</script>",
      "Tom & Jerry <b>",
    ]);
    expect(doc.title).toBe("A <title>");
    expect(doc.documentElement.lang).toBe("en");
  });

  it("escapes the language too", () => {
    const html = sectionHtml([paragraph("x")], "t", `en" onload="x`);
    expect(html).not.toContain(`" onload="`);
  });
});

describe("textPlaces", () => {
  const file = "  Um  título \r\n\r\n\r\nPrimeira\r\nlinha 😀 coração.\r\n \r\n\tFim do  livro\r\n";
  const sections = sectionsOf(paragraphsOf(file), 10);
  const places = textPlaces(sections);
  const shown = sections.map((paragraphs) => {
    const html = sectionHtml(paragraphs, "t", null);
    return new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";
  });

  it.each(["Um", "título", "Primeira", "linha", "coração", "Fim", "livro"])("finds %s on screen and back in the file", (word) => {
    const offset = file.indexOf(word);
    const place = places.find({ segment: 0, offset });
    expect(shown[place.index]?.slice(place.offset)).toMatch(new RegExp(`^${word}`));
    expect(places.locate(place)).toEqual({ segment: 0, offset });
  });

  it("stays within the book at its ends", () => {
    expect(places.locate({ index: 0, offset: 0 })).toEqual({ segment: 0, offset: file.indexOf("Um") });
    const last = { index: shown.length - 1, offset: 10_000 };
    expect(places.locate(last)).toEqual({ segment: 0, offset: file.indexOf("livro") + "livro".length });
    expect(places.find({ segment: 0, offset: 0 })).toEqual({ index: 0, offset: 0 });
    expect(textPlaces([[]]).locate({ index: 0, offset: 3 })).toEqual({ segment: 0, offset: 0 });
  });
});
