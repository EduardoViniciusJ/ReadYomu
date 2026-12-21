import { afterEach, describe, expect, it } from "vitest";
import { adoptedStyle, canAdoptStyles } from "./adoptedStyle";

// jsdom builds stylesheets but has no `adoptedStyleSheets`; a list stands in for it.
function withAdoptedSheets(): CSSStyleSheet[] {
  const sheets: CSSStyleSheet[] = [];
  Object.defineProperty(document, "adoptedStyleSheets", {
    configurable: true,
    get: () => [...sheets],
    set: (next: CSSStyleSheet[]) => sheets.splice(0, sheets.length, ...next),
  });
  return sheets;
}

afterEach(() => {
  delete (document as Partial<Document>).adoptedStyleSheets;
  document.body.replaceChildren();
});

describe("adopted style", () => {
  it("is used only where the web engine has adopted stylesheets", () => {
    expect(canAdoptStyles(document)).toBe(false);
    withAdoptedSheets();
    expect(canAdoptStyles(document)).toBe(true);
  });

  it("puts the text in a stylesheet, never in the page", () => {
    const sheets = withAdoptedSheets();
    const style = adoptedStyle(document);
    document.body.append(style);
    style.textContent = ".xterm span { color: red; }";
    expect(style.tagName).toBe("TEMPLATE");
    expect(style.innerHTML).toBe("");
    expect(style.textContent).toBe(".xterm span { color: red; }");
    expect(sheets).toHaveLength(1);
    expect(sheets[0]?.cssRules[0]?.cssText).toBe(".xterm span { color: red; }");
    style.textContent = ".xterm { width: 2px; }";
    expect(sheets).toHaveLength(1);
    expect(sheets[0]?.cssRules[0]?.cssText).toBe(".xterm { width: 2px; }");
  });

  it("takes its stylesheet away when removed", () => {
    const sheets = withAdoptedSheets();
    const kept = adoptedStyle(document);
    const removed = adoptedStyle(document);
    document.body.append(kept, removed);
    kept.textContent = "a { color: blue; }";
    removed.textContent = "b { color: red; }";
    removed.remove();
    expect(removed.isConnected).toBe(false);
    expect(sheets.map((sheet) => sheet.cssRules[0]?.cssText)).toEqual(["a { color: blue; }"]);
  });
});
