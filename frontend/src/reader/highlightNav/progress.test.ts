import { describe, expect, it } from "vitest";
import { pdfProgress, sectionProgress } from "./progress";

describe("pdfProgress", () => {
  it("counts the pages before and how far down the page", () => {
    expect(pdfProgress({ segment: 3, offset: 500 }, 10)).toBeCloseTo(0.35);
  });

  it("never passes the end", () => {
    expect(pdfProgress({ segment: 12, offset: 0 }, 10)).toBe(1);
  });

  it("knows nothing before the pages are known", () => {
    expect(pdfProgress({ segment: 3, offset: 500 }, 0)).toBeNull();
  });
});

describe("sectionProgress", () => {
  // Three sections: a short one, a long one and the last.
  const fractions = [0, 0.1, 0.9, 1];

  it("places the text inside its section", () => {
    expect(sectionProgress(fractions, 1, 250, 1000)).toBeCloseTo(0.3);
  });

  it("stays in the section when the offset passes its text", () => {
    expect(sectionProgress(fractions, 1, 5000, 1000)).toBeCloseTo(0.9);
  });

  it("uses the start of a section with no text", () => {
    expect(sectionProgress(fractions, 2, 0, 0)).toBeCloseTo(0.9);
  });

  it("knows nothing of a section the bar does not have", () => {
    expect(sectionProgress(fractions, 3, 0, 100)).toBeNull();
    expect(sectionProgress([], 0, 0, 100)).toBeNull();
  });
});
