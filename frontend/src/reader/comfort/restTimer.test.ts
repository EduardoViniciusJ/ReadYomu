import { describe, expect, it } from "vitest";
import { isDue, NEW_TIMER, type RestTimer, snooze, tick } from "./restTimer";

const ON = { enabled: true, minutes: 10 };
const MINUTE = 60_000;

/** One look a second, for `minutes`. */
function pass(timer: RestTimer, minutes: number, reading = true, rest = ON): RestTimer {
  let next = timer;
  for (let second = 0; second < minutes * 60; second++) next = tick(next, 1_000, reading, rest);
  return next;
}

describe("reminder to rest", () => {
  it("is due after the minutes chosen of reading, not before", () => {
    const almost = pass(NEW_TIMER, 9);
    expect(isDue(almost, ON)).toBe(false);
    expect(isDue(pass(almost, 1), ON)).toBe(true);
  });

  it("waits while not reading, without forgetting a short stop", () => {
    const paused = pass(pass(NEW_TIMER, 9), 4, false);
    expect(isDue(paused, ON)).toBe(false);
    expect(isDue(pass(paused, 1), ON)).toBe(true);
  });

  it("starts again after five minutes away, which were a rest", () => {
    const rested = pass(pass(NEW_TIMER, 10), 5, false);
    expect(rested.worked).toBe(0);
    expect(isDue(pass(rested, 9), ON)).toBe(false);
    expect(isDue(pass(rested, 10), ON)).toBe(true);
  });

  it("counts a suspended computer as time away, not as reading", () => {
    const short = tick(pass(NEW_TIMER, 9), 60_000, true, ON);
    expect(short.worked).toBe(9 * MINUTE);
    expect(tick(pass(NEW_TIMER, 9), 60 * MINUTE, true, ON).worked).toBe(0);
  });

  it("asks again five minutes of reading after being put off", () => {
    const later = snooze(pass(NEW_TIMER, 10), ON);
    expect(isDue(later, ON)).toBe(false);
    expect(isDue(pass(later, 4), ON)).toBe(false);
    expect(isDue(pass(later, 5), ON)).toBe(true);
  });

  it("does not count while off, and forgets what it had", () => {
    const off = { enabled: false, minutes: 10 };
    const timer = pass(pass(NEW_TIMER, 9), 1, true, off);
    expect(timer).toEqual(NEW_TIMER);
    expect(isDue({ worked: 60 * MINUTE, away: 0 }, off)).toBe(false);
  });
});
