import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PassageRequest } from "../../contracts";
import type { PdfDocument } from "./engine";
import { findLetters, locateInPdf } from "./passage";
import { linesHtml, stubLayout } from "./testPages";

let restore = () => {};
beforeEach(() => {
  restore = stubLayout();
});
afterEach(() => restore());

/** pdf.js gives a line per run of text, without line breaks in the text itself. */
function pdf(...pages: string[][]) {
  const release = vi.fn();
  const canvases: unknown[] = [];
  const doc: PdfDocument = {
    pageCount: pages.length,
    page: async (index) => ({
      size: { width: 600, height: 800 },
      draw: (_scale, canvas, text) => {
        canvases.push(canvas);
        if (text) text.innerHTML = linesHtml(pages[index] ?? []);
        return { done: Promise.resolve(), cancel: () => {} };
      },
      links: async () => [],
      release,
    }),
  };
  return { doc, release, canvases };
}

/** The text of each page to highlight, from page `first` on. */
const passage = (texts: string[], first = 0, around: Partial<PassageRequest> = {}): PassageRequest => ({
  requestId: "r1",
  bookId: "b1",
  waitMs: 1000,
  parts: texts.map((text, at) => ({ segment: first + at, start: 0, end: text.length, text })),
  prefix: "",
  suffix: "",
  ...around,
});

describe("locateInPdf", () => {
  it("gives the same place as a selection of the text, in a page that is not on screen", async () => {
    const { doc, release, canvases } = pdf(["outra"], ["página 1", "um coração", "aberto no texto"]);
    const place = await locateInPdf(doc, passage(["coração\r\naberto"], 1));
    expect(place).toMatchObject({ segment: 1, offset: 25, quote: "coração aberto", prefix: "página 1um ", suffix: " no texto" });
    expect(place?.anchor).toEqual({
      parts: [{ page: 1, start: 11, end: 24, rects: [expect.objectContaining({ y: 0.025, h: 0.025 }), expect.objectContaining({ y: 0.05, h: 0.025 })] }],
    });
    // Only the text was drawn, and nothing stays behind.
    expect(canvases).toEqual([null]);
    expect(release).toHaveBeenCalledOnce();
    expect(document.querySelector("[data-page]")).toBeNull();
  });

  it("goes through pages, one part for each", async () => {
    const { doc } = pdf(["Início.", "O fim"], ["do meio"], ["da frase. Outra."]);
    const place = await locateInPdf(doc, passage(["O fim", "do meio", "da frase."]));
    expect(place?.quote).toBe("O fim do meio da frase.");
    const parts = place && "parts" in place.anchor ? place.anchor.parts : [];
    expect(parts.map(({ page, start, end }) => [page, start, end])).toEqual([[0, 7, 12], [1, 0, 7], [2, 0, 9]]);
  });

  it("is null when a page has no such text, and leaves nothing behind", async () => {
    const { doc, release } = pdf(["O fim"], ["de outra coisa"]);
    expect(await locateInPdf(doc, passage(["O fim", "da frase."]))).toBeNull();
    expect(release).toHaveBeenCalledTimes(2);
    expect(document.querySelector("[data-page]")).toBeNull();
  });

  it("leaves nothing behind when a page cannot be drawn", async () => {
    const { doc } = pdf(["O fim"]);
    const broken: PdfDocument = { ...doc, page: () => Promise.reject(new Error("broken")) };
    await expect(locateInPdf(broken, passage(["O fim"]))).rejects.toThrow("broken");
    expect(document.querySelector('[aria-hidden="true"]')).toBeNull();
  });
});

describe("findLetters", () => {
  const find = (text: string, quote: string, start = 0, prefix = "", suffix = "") => {
    const span = findLetters(text, { text: quote, start }, prefix, suffix);
    return span && [span.start, text.slice(span.start, span.end)];
  };

  it("does not mind hyphens, ligatures, spaces and case", () => {
    expect(find("a cora-ção  final!", "Coração ﬁnal")).toEqual([2, "cora-ção  final"]);
    expect(find("o ﬁm", "fim")).toEqual([2, "ﬁm"]);
  });

  // As in Rust: a PDF may have the accent apart from its letter, or lose it.
  it("does not mind accents, but tells letters and digits apart", () => {
    expect(find("o cora\u00e7a\u0303o", "coração")).toEqual([2, "cora\u00e7a\u0303o"]);
    expect(find("a irma\u0303.", "irmã.")).toEqual([2, "irma\u0303."]);
    expect(find("o mar", "lar")).toBeNull();
    expect(find("em 1998", "1999")).toBeNull();
    expect(find("texto", "…")).toBeNull();
  });

  it("takes the signs around the letters, when the page has them", () => {
    expect(find("Ela disse: “O fim.” E saiu.", "“O fim.”")).toEqual([11, "“O fim.”"]);
    expect(find("Ela disse: O fim! E saiu.", "“O fim.”")).toEqual([11, "O fim"]);
    expect(find("O fim. E saiu.", "O fim")).toEqual([0, "O fim"]);
  });

  it("counts UTF-16 units and keeps an emoji whole", () => {
    expect(find("😀 mar 😀", "mar")).toEqual([3, "mar"]);
  });

  it("chooses a repeated text by its neighbors, and then by how near it is", () => {
    const text = "um mar azul, um mar verde, um mar";
    expect(find(text, "mar", 0, "um ", " verde")).toEqual([16, "mar"]);
    expect(find("mar mar mar", "mar", 9)).toEqual([8, "mar"]);
  });
});
