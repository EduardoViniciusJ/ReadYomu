import { afterEach, describe, expect, it, vi } from "vitest";
import { firstDay, lastDays, levelOf, nextDay, streakDays } from "./board";
import { duration, formatDay, utcOffsetMinutes, weekdayOf } from "./days";

/** 2026-12-15, a Tuesday. */
const TODAY = Date.UTC(2026, 11, 15) / 86_400_000;

afterEach(() => vi.restoreAllMocks());

describe("time zone", () => {
  it.each([
    ["Brasília", 180, -180],
    ["Tokyo", -540, 540],
    ["London in winter", 0, 0],
  ])("turns the JavaScript offset of %s around", (_, fromJavaScript, expected) => {
    vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(fromJavaScript);
    expect(utcOffsetMinutes()).toBe(expected);
  });

  it.each(["America/Sao_Paulo", "Asia/Tokyo"])("shows the same date in %s", (zone) => {
    const before = process.env.TZ;
    process.env.TZ = zone;
    try {
      expect(formatDay(TODAY, "pt-BR", { dateStyle: "short" })).toBe("15/12/2026");
      expect(weekdayOf(TODAY)).toBe(2);
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
});

it("writes hours and minutes", () => {
  expect([0, 59, 60, 3_540, 3_600, 4_830].map(duration)).toEqual(["0 min", "0 min", "1 min", "59 min", "1 h", "1 h 20 min"]);
});

describe("board", () => {
  it("leaves a day under a minute empty", () => {
    expect([0, 59, 60, 899, 900, 1_800, 3_600, 86_400].map(levelOf)).toEqual([0, 0, 1, 1, 2, 3, 4, 4]);
  });

  it("starts on a Sunday, inside the 53 weeks Rust sends", () => {
    for (let today = TODAY; today < TODAY + 7; today++) {
      expect(weekdayOf(firstDay(today))).toBe(0);
      expect(today - firstDay(today)).toBeLessThan(53 * 7);
    }
  });

  it("moves with the arrows and stays inside", () => {
    expect(nextDay("ArrowUp", TODAY, TODAY)).toBe(TODAY - 1);
    expect(nextDay("ArrowLeft", TODAY, TODAY)).toBe(TODAY - 7);
    expect(nextDay("ArrowRight", TODAY, TODAY)).toBe(TODAY);
    expect(nextDay("Home", TODAY, TODAY)).toBe(firstDay(TODAY));
    expect(nextDay("ArrowLeft", firstDay(TODAY), TODAY)).toBe(firstDay(TODAY));
    expect(nextDay("End", firstDay(TODAY), TODAY)).toBe(TODAY);
    expect(nextDay("a", TODAY, TODAY)).toBeNull();
  });

  it("fills the days without reading", () => {
    const read = { day: TODAY - 1, seconds: 600, pages: 2 };
    expect(lastDays([read], TODAY, 3)).toEqual([{ day: TODAY - 2, seconds: 0, pages: 0 }, read, { day: TODAY, seconds: 0, pages: 0 }]);
  });
});

describe("days of the current streak", () => {
  const read = (...days: number[]) => days.map((day) => ({ day, seconds: 60, pages: 1 }));
  const marked = (days: number[], streak: number) => {
    const inStreak = streakDays(read(...days), TODAY, streak);
    return [-4, -3, -2, -1, 0, 1].filter((offset) => inStreak(TODAY + offset));
  };

  it("end today when today has reading", () => {
    expect(marked([TODAY - 3, TODAY - 1, TODAY], 2)).toEqual([-1, 0]);
  });

  it("end yesterday while today has none", () => {
    expect(marked([TODAY - 2, TODAY - 1], 2)).toEqual([-2, -1]);
  });

  it("are none without a streak", () => {
    expect(marked([TODAY - 3], 0)).toEqual([]);
  });

  it("do not count less than a minute today", () => {
    const inStreak = streakDays([...read(TODAY - 1), { day: TODAY, seconds: 40, pages: 0 }], TODAY, 1);
    expect([inStreak(TODAY - 1), inStreak(TODAY)]).toEqual([true, false]);
  });
});
