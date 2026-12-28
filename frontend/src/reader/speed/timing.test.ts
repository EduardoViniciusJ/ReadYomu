import { describe, expect, it } from "vitest";
import { MAX_WPM, MIN_WPM, nextSpeed, timeOf } from "./timing";

/** At 300 words per minute, a plain word takes 200 ms. */
const at300 = (word: string, ending: Parameters<typeof timeOf>[1] = null) => timeOf(word, ending, 300);

describe("timeOf", () => {
  it("follows the speed", () => {
    expect(timeOf("casa", null, 300)).toBeCloseTo(200);
    expect(timeOf("casa", null, 250)).toBeCloseTo(240);
    expect(timeOf("casa", null, 600)).toBeCloseTo(100);
  });

  it("gives a long word more time, up to a limit", () => {
    expect(at300("n".repeat(8))).toBeCloseTo(200);
    expect(at300("n".repeat(9))).toBeCloseTo(210);
    expect(at300("n".repeat(12))).toBeCloseTo(240);
    expect(at300("n".repeat(20))).toBeCloseTo(320);
    expect(at300("n".repeat(30))).toBeCloseTo(320);
  });

  it("counts letters, not the signs around them or the pieces of an accent", () => {
    expect(at300("“(estradas)”")).toBeCloseTo(200);
    expect(at300("e\u0301".repeat(8))).toBeCloseTo(200);
  });

  it.each(["casa,", "casa;", "casa:", "casa…", "casa...", "“casa,”", "casa),"])("pauses after %s", (word) => {
    expect(at300(word)).toBeCloseTo(400);
  });

  it("does not pause for signs inside the word or for an abbreviation", () => {
    for (const word of ["3,5", "10:30", "Dr.", "“casa”"]) expect(at300(word), word).toBeCloseTo(200);
  });

  it("pauses more at the end of a sentence, and even more at the end of a paragraph", () => {
    expect(at300("casa.", "sentence")).toBeCloseTo(500);
    expect(at300("casa", "sentence")).toBeCloseTo(500);
    expect(at300("casa.", "paragraph")).toBeCloseTo(700);
  });

  it("counts only the longest pause", () => {
    expect(at300("casa…", "sentence")).toBeCloseTo(500);
    expect(at300("casa:", "paragraph")).toBeCloseTo(700);
  });

  it("adds the pause to the time of a long word", () => {
    expect(at300(`${"n".repeat(12)},`)).toBeCloseTo(440);
  });
});

describe("nextSpeed", () => {
  it("goes in steps of 25", () => {
    expect(nextSpeed(250, 1)).toBe(275);
    expect(nextSpeed(250, -1)).toBe(225);
  });

  it("stops at the limits", () => {
    expect(nextSpeed(MAX_WPM - 10, 1)).toBe(MAX_WPM);
    expect(nextSpeed(MAX_WPM, 1)).toBe(MAX_WPM);
    expect(nextSpeed(MIN_WPM + 10, -1)).toBe(MIN_WPM);
    expect(nextSpeed(MIN_WPM, -1)).toBe(MIN_WPM);
  });
});
