import { describe, expect, it } from "vitest";
import { decodeText, paragraphsOf, sectionHtml, sectionsOf } from "./text";

const bytes = (...values: number[]) => new Uint8Array(values).buffer;

describe("decodeText", () => {
  it("reads UTF-8 and drops the BOM", () => {
    expect(decodeText(new TextEncoder().encode("\uFEFFAção").buffer)).toBe("Ação");
  });

  it("reads UTF-16 with a BOM", () => {
    expect(decodeText(bytes(0xff, 0xfe, 0x41, 0x00, 0xe7, 0x00))).toBe("Aç");
    expect(decodeText(bytes(0xfe, 0xff, 0x00, 0x41, 0x00, 0xe7))).toBe("Aç");
  });

  it("falls back to Windows-1252 when the bytes are not UTF-8", () => {
    expect(decodeText(bytes(0x41, 0xe7, 0xe3, 0x6f, 0x93, 0x94))).toBe("Ação\u201C\u201D");
  });
});

describe("paragraphsOf", () => {
  it("splits by blank lines and joins wrapped lines", () => {
    expect(paragraphsOf("First line\nstill first.\n\n\r\nSecond.\r\n  \nThird")).toEqual(["First line still first.", "Second.", "Third"]);
  });

  it("uses one paragraph per line when there are no blank lines", () => {
    expect(paragraphsOf("One\r\nTwo\nThree\n")).toEqual(["One", "Two", "Three"]);
  });

  it("has no paragraphs for an empty text", () => {
    expect(paragraphsOf(" \n\n ")).toEqual([]);
  });
});

describe("sectionsOf", () => {
  it("groups paragraphs up to the size and never splits one", () => {
    const sections = sectionsOf(["aaaa", "bbbb", "cccccccccc", "d"], 8);
    expect(sections).toEqual([["aaaa", "bbbb"], ["cccccccccc"], ["d"]]);
  });

  it("always has a section, even for an empty text", () => {
    expect(sectionsOf([], 8)).toEqual([[]]);
  });
});

describe("sectionHtml", () => {
  it("puts each paragraph in a <p> as text, so markup in a TXT is only shown", () => {
    const html = sectionHtml(["<script>parent.hacked = 1</script>", "Tom & Jerry <b>"], "A <title>", "en");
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
    const html = sectionHtml(["x"], "t", `en" onload="x`);
    expect(html).not.toContain(`" onload="`);
  });
});
