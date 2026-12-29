import { describe, expect, it } from "vitest";
import { DEFAULT_READING_SETTINGS as SETTINGS } from "../../dev/sampleBackend";
import { sideRoom } from "./sideRoom";

function area(width: number, pageLeft?: number) {
  const element = document.createElement("div");
  Object.defineProperty(element, "clientWidth", { value: width });
  element.getBoundingClientRect = () => ({ left: 100 }) as DOMRect;
  if (pageLeft !== undefined) {
    const page = element.appendChild(document.createElement("div"));
    page.setAttribute("data-page", "0");
    page.getBoundingClientRect = () => ({ left: pageLeft }) as DOMRect;
  }
  return element;
}

describe("the room beside the page", () => {
  it("is what the column of text leaves, and at least the margin", () => {
    const settings = { ...SETTINGS, columns: "one", columnWidth: 680, pageMargin: 48 } as const;
    expect(sideRoom(area(1280), "epub", settings)).toBe(300);
    expect(sideRoom(area(600), "txt", settings)).toBe(48);
    expect(sideRoom(area(600), "epub", { ...settings, pageMargin: 8 })).toBe(8);
  });

  it("is where the page of a PDF starts", () => {
    expect(sideRoom(area(900, 345), "pdf", SETTINGS)).toBe(245);
    expect(sideRoom(area(900, 100), "pdf", SETTINGS)).toBe(0);
  });

  it("is enough before anything can be measured", () => {
    expect(sideRoom(area(0), "epub", SETTINGS)).toBeGreaterThanOrEqual(40);
    expect(sideRoom(area(900), "pdf", SETTINGS)).toBeGreaterThanOrEqual(40);
  });
});
