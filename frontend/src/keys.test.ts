import { describe, expect, it } from "vitest";
import { GENERAL_KEYS, LIBRARY_KEYS, PDF_KEYS, pressed } from "./keys";

const event = (key: string, ctrlKey = false, metaKey = false) => ({ key, ctrlKey, metaKey });

describe("pressed", () => {
  it("needs Ctrl (or Command) exactly when the shortcut has it", () => {
    expect(pressed(GENERAL_KEYS.palette, event("k", true))).toBe(true);
    expect(pressed(GENERAL_KEYS.palette, event("K", false, true))).toBe(true);
    expect(pressed(GENERAL_KEYS.palette, event("k"))).toBe(false);
  });

  it("takes the keys a layout may give for one shortcut", () => {
    expect(pressed(GENERAL_KEYS.shortcuts, event("?", true))).toBe(true);
    expect(pressed(PDF_KEYS.zoomIn, event("=", true))).toBe(true);
  });

  it("needs Shift when the shortcut has it", () => {
    expect(pressed(LIBRARY_KEYS.searchBooks, { ...event("F", true), shiftKey: true })).toBe(true);
    expect(pressed(LIBRARY_KEYS.searchBooks, { ...event("f", true), shiftKey: false })).toBe(false);
  });
});
