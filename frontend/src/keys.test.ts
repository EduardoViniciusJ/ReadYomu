import { describe, expect, it } from "vitest";
import { CANVAS_KEYS, GENERAL_KEYS, LIBRARY_KEYS, PDF_KEYS, pressed } from "./keys";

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
    expect(pressed(CANVAS_KEYS.redo, { ...event("Z", true), shiftKey: true })).toBe(true);
    expect(pressed(CANVAS_KEYS.redo, { ...event("z", true), shiftKey: false })).toBe(false);
  });

  it("searches the library with Ctrl+F, and with Shift too as before", () => {
    expect(pressed(LIBRARY_KEYS.search, { ...event("f", true), shiftKey: false })).toBe(true);
    expect(pressed(LIBRARY_KEYS.search, { ...event("F", true), shiftKey: true })).toBe(true);
  });
});
