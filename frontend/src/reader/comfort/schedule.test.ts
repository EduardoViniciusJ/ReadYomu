import { describe, expect, it } from "vitest";
import type { WarmMode } from "../../contracts";
import { fromClock, minutesOfDay, toClock, warmActive } from "./schedule";

const at = (clock: string) => {
  const [hours, minutes] = clock.split(":").map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
};
const warm = (mode: WarmMode, from: string, to: string) => ({ mode, from: at(from), to: at(to), intensity: 30 });
const activeAt = (from: string, to: string, times: string[]) => times.map((time) => warmActive(warm("schedule", from, to), at(time)));

describe("warm light", () => {
  it("is never on when off, and always when on, whatever the times", () => {
    for (const time of ["00:00", "12:00", "23:59"]) {
      expect(warmActive(warm("off", "00:00", "23:59"), at(time))).toBe(false);
      expect(warmActive(warm("on", "22:00", "06:00"), at(time))).toBe(true);
    }
  });

  it("runs from the start up to the end, within a day", () => {
    expect(activeAt("18:00", "21:00", ["17:59", "18:00", "20:59", "21:00"])).toEqual([false, true, true, false]);
  });

  it("goes past midnight when the end comes before the start", () => {
    expect(activeAt("22:00", "06:00", ["21:59", "22:00", "23:00", "00:00", "05:59", "06:00", "12:00"])).toEqual([
      false,
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  it("never turns on with the same start and end", () => {
    expect(activeAt("08:00", "08:00", ["07:59", "08:00", "08:01"])).toEqual([false, false, false]);
  });
});

describe("times of the day", () => {
  it("counts the minutes of the local clock", () => {
    expect(minutesOfDay(new Date(2026, 0, 1, 22, 5, 59))).toBe(1325);
  });

  it("writes and reads the time of a field", () => {
    expect([0, 65, 1439].map(toClock)).toEqual(["00:00", "01:05", "23:59"]);
    expect(["00:00", "01:05", "23:59"].map(fromClock)).toEqual([0, 65, 1439]);
  });

  it("reads nothing from what is not a time", () => {
    for (const text of ["", "1:05", "24:00", "12:60", "ab:cd", "12:00:00"]) {
      expect(fromClock(text), text).toBeNull();
    }
  });
});
