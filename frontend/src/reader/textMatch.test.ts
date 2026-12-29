import { afterEach, describe, expect, it, vi } from "vitest";
import { addMark, offsetOf, rangeAt, rangeNear, rangeOfOccurrence } from "./textMatch";

const body = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;

describe("rangeNear", () => {
  it("finds the text at the offset, across elements and line breaks", () => {
    const page = body("<p>o <em>cora</em>ção\n  partido</p><p>o coração partido</p>");
    const second = (page.textContent ?? "").lastIndexOf("coração");
    expect(rangeNear(page, "coração partido", 2)?.toString()).toBe("coração\n  partido");
    expect(rangeNear(page, "coração partido", second)?.startOffset).toBe(2);
  });

  it("goes to the nearest one if the text moved, and to none if it is gone", () => {
    const page = body("<p>a fim</p><p>bbbbbbbbbb fim</p>");
    expect(rangeNear(page, "fim", 14)?.startContainer.textContent).toBe("bbbbbbbbbb fim");
    expect(rangeNear(page, "começo", 0)).toBeNull();
  });

  it("takes the query as text, not as a pattern", () => {
    expect(rangeNear(body("<p>1+1 (a.b)</p>"), "1+1 (a.b)", 0)?.toString()).toBe("1+1 (a.b)");
    expect(rangeNear(body("<p>axb</p>"), "a.b", 0)).toBeNull();
  });
});

describe("rangeOfOccurrence", () => {
  it("counts the places in a text layer, where lines have no space between them", () => {
    const layer = body("<span>meu coração</span><span>partido</span><span>coração partido</span>");
    expect(rangeOfOccurrence(layer, "coração partido", 0)?.toString()).toBe("coraçãopartido");
    expect(rangeOfOccurrence(layer, "coração partido", 1)?.toString()).toBe("coração partido");
    // pdf.js and PDFium may split the text differently: the last one is better than none.
    expect(rangeOfOccurrence(layer, "coração partido", 5)?.toString()).toBe("coração partido");
  });
});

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

describe("addMark", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("takes away only its own range, as with the same book on both sides", () => {
    const highlights = new Map<string, { ranges: Range[] }>();
    vi.stubGlobal("CSS", { highlights });
    vi.stubGlobal("Highlight", class { ranges: Range[]; constructor(...ranges: Range[]) { this.ranges = ranges; } });
    document.body.innerHTML = "<p>left</p><p>right</p>";
    const [left, right] = Array.from(document.querySelectorAll("p"), (p) => rangeAt(p, 0, 2)) as [Range, Range];
    const takeLeft = addMark(left);
    const takeRight = addMark(right);
    expect(highlights.get("search")?.ranges).toEqual([left, right]);
    takeLeft();
    expect(highlights.get("search")?.ranges).toEqual([right]);
    takeRight();
    expect(highlights.has("search")).toBe(false);
  });
});
