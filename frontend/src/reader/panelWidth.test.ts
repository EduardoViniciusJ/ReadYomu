import { describe, expect, it } from "vitest";
import { clampPanelWidth, maxPanelWidth, widthAfterKey } from "./panelWidth";

describe("panel width limits", () => {
  it("is 60% of the window, leaving the book 400 px", () => {
    expect(maxPanelWidth(1600)).toBe(960);
    expect(maxPanelWidth(1000)).toBe(600);
    expect(maxPanelWidth(800)).toBe(400);
  });

  it("never drops below 280, even when the book does not fit", () => {
    expect(maxPanelWidth(600)).toBe(280);
    expect(clampPanelWidth(900, 600)).toBe(280);
  });

  it("clamps a width into the limits", () => {
    expect(clampPanelWidth(100, 1600)).toBe(280);
    expect(clampPanelWidth(5000, 1600)).toBe(960);
    expect(clampPanelWidth(400.4, 1600)).toBe(400);
  });

  it("moves with the arrows, Home and End, inside the limits", () => {
    expect(widthAfterKey("ArrowLeft", 360, 1600)).toBe(380);
    expect(widthAfterKey("ArrowRight", 360, 1600)).toBe(340);
    expect(widthAfterKey("ArrowRight", 285, 1600)).toBe(280);
    expect(widthAfterKey("ArrowLeft", 955, 1600)).toBe(960);
    expect(widthAfterKey("Home", 500, 1600)).toBe(280);
    expect(widthAfterKey("End", 500, 1600)).toBe(960);
    expect(widthAfterKey("a", 500, 1600)).toBeNull();
  });
});
