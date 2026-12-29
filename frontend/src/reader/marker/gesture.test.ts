import { describe, expect, it } from "vitest";
import { createGesture } from "./gesture";

const at = (clientX: number, clientY = 10) => ({ clientX, clientY });
const key = (name: string, shiftKey = false, ctrlKey = false) => ({ key: name, shiftKey, ctrlKey });

describe("which selections the marker may paint", () => {
  it("takes a drag, once the button is released", () => {
    const gesture = createGesture();
    gesture.down(at(10));
    expect(gesture.markable()).toBe(false);
    gesture.up(at(80));
    expect(gesture.markable()).toBe(true);
  });

  it("leaves out a click and a double click", () => {
    const gesture = createGesture();
    for (const x of [10, 11]) {
      gesture.down(at(x));
      gesture.up(at(x));
    }
    expect(gesture.markable()).toBe(false);
  });

  it("waits for Shift to be released", () => {
    const gesture = createGesture();
    gesture.keyUp(key("ArrowRight", true));
    expect(gesture.markable()).toBe(false);
    gesture.keyUp(key("Shift"));
    expect(gesture.markable()).toBe(true);
  });

  it("takes nothing from a tap on Shift alone", () => {
    const gesture = createGesture();
    gesture.down(at(10));
    gesture.up(at(10));
    gesture.keyUp(key("Shift"));
    expect(gesture.markable()).toBe(false);
  });

  it("takes Shift only with the keys that move through the text", () => {
    for (const [name, ctrl] of [["A", false], ["C", true], ["Enter", false], ["Tab", false]] as const) {
      const gesture = createGesture();
      gesture.keyUp(key(name, true, ctrl));
      gesture.keyUp(key("Shift"));
      expect(gesture.markable(), name).toBe(false);
    }
    for (const name of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]) {
      const gesture = createGesture();
      gesture.keyUp(key(name, true));
      gesture.keyUp(key("Shift"));
      expect(gesture.markable(), name).toBe(true);
    }
  });

  it("takes Shift with a click", () => {
    const gesture = createGesture();
    gesture.down(at(10));
    gesture.up({ ...at(10), shiftKey: true });
    expect(gesture.markable()).toBe(false);
    gesture.keyUp(key("Shift"));
    expect(gesture.markable()).toBe(true);
  });

  it("tells whether another press came after the selection", () => {
    const gesture = createGesture();
    gesture.down(at(10));
    gesture.up(at(80));
    const unchanged = gesture.unchanged();
    expect(gesture.unchanged()).toBe(unchanged);
    expect(unchanged()).toBe(true);
    gesture.down(at(10));
    expect(unchanged()).toBe(false);
    gesture.up(at(80));
    expect(gesture.unchanged()).not.toBe(unchanged);
  });

  it("leaves out select all", () => {
    const gesture = createGesture();
    gesture.down(at(10));
    gesture.up(at(80));
    gesture.keyUp(key("a", false, true));
    expect(gesture.markable()).toBe(false);
  });

  it("leaves out a press that ended away from the window", () => {
    const gesture = createGesture();
    gesture.down(at(10));
    gesture.up();
    expect(gesture.markable()).toBe(false);
  });
});
