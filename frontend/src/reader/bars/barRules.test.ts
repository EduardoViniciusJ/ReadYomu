import { beforeEach, describe, expect, it } from "vitest";
import { type BarClock, type BarEvent, type Bars, BOTTOM_EDGE, CLICK_MS, createBars, DISMISS_MS, type Hold, IDLE_MS, TOP_EDGE } from "./barRules";

/** A clock that only moves when told to. */
function fakeClock() {
  let time = 0;
  let waiting: { at: number; action: () => void }[] = [];
  const clock: BarClock = {
    after: (ms, action) => {
      const timer = { at: time + ms, action };
      waiting.push(timer);
      return () => {
        waiting = waiting.filter((other) => other !== timer);
      };
    },
  };
  const pass = (ms: number) => {
    const end = time + ms;
    for (;;) {
      const next = waiting.filter(({ at }) => at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      waiting = waiting.filter((other) => other !== next);
      time = next.at;
      next.action();
    }
    time = end;
  };
  return { clock, pass, timers: () => waiting.length };
}

const HEIGHT = 800;
const MIDDLE = HEIGHT / 2;

let time: ReturnType<typeof fakeClock>;
let changes: boolean[];
let bars: Bars;

beforeEach(() => {
  time = fakeClock();
  changes = [];
  bars = createBars(time.clock, (visible) => changes.push(visible));
});

const send = (event: BarEvent) => bars.send(event);
const mouse = (y: number, x = 300) => send({ type: "moved", x, y, height: HEIGHT });
const visible = () => bars.visible();
/** The bars are out of the way, with the mouse at rest in the middle. */
const reading = () => {
  send({ type: "opened" });
  mouse(MIDDLE);
  send({ type: "turned" });
  expect(visible()).toBe(false);
};

describe("the bars hide", () => {
  it("2 seconds after the book opened, if nothing happens", () => {
    send({ type: "opened" });
    expect(visible()).toBe(true);
    time.pass(IDLE_MS - 1);
    expect(visible()).toBe(true);
    time.pass(1);
    expect(visible()).toBe(false);
  });

  it("at once when the page turns", () => {
    send({ type: "opened" });
    expect(visible()).toBe(true);
    send({ type: "turned" });
    expect(visible()).toBe(false);
  });

  it("2 seconds after the mouse stopped, counting again at each move", () => {
    send({ type: "opened" });
    time.pass(IDLE_MS - 100);
    mouse(MIDDLE);
    time.pass(IDLE_MS - 100);
    expect(visible()).toBe(true);
    mouse(MIDDLE + 5);
    time.pass(IDLE_MS - 1);
    expect(visible()).toBe(true);
    time.pass(1);
    expect(visible()).toBe(false);
  });

  it("with a click in the middle, after waiting for a second one", () => {
    send({ type: "opened" });
    send({ type: "clicked" });
    time.pass(CLICK_MS - 1);
    expect(visible()).toBe(true);
    time.pass(1);
    expect(visible()).toBe(false);
  });
});

describe("the bars come back", () => {
  it.each([
    ["near the top", TOP_EDGE],
    ["near the bottom", HEIGHT - BOTTOM_EDGE],
  ])("with the mouse %s", (_, y) => {
    reading();
    mouse(y);
    expect(visible()).toBe(true);
  });

  it("not with the mouse in the middle of the page", () => {
    reading();
    for (const y of [TOP_EDGE + 1, MIDDLE, HEIGHT - BOTTOM_EDGE - 1]) mouse(y);
    expect(visible()).toBe(false);
    // The rules are alive: the edge does bring them.
    mouse(0);
    expect(visible()).toBe(true);
  });

  it("not when the page moves under a mouse at rest", () => {
    send({ type: "opened" });
    mouse(TOP_EDGE - 10);
    expect(visible()).toBe(true);
    send({ type: "turned" });
    // The browser tells a move with the same place when what is under the mouse changes.
    mouse(TOP_EDGE - 10);
    expect(visible()).toBe(false);
    mouse(TOP_EDGE - 12);
    expect(visible()).toBe(true);
  });

  it("with a click in the middle", () => {
    reading();
    send({ type: "clicked" });
    time.pass(CLICK_MS);
    expect(visible()).toBe(true);
    time.pass(IDLE_MS);
    expect(visible()).toBe(false);
  });

  it("not with a double click, which selects a word", () => {
    reading();
    changes = [];
    send({ type: "clicked" });
    time.pass(CLICK_MS - 50);
    send({ type: "clicked" });
    send({ type: "doubleClicked" });
    time.pass(CLICK_MS * 2);
    expect(changes).toEqual([]);
    send({ type: "clicked" });
    time.pass(CLICK_MS);
    expect(changes).toEqual([true]);
  });

  it("with Tab or Escape", () => {
    reading();
    send({ type: "asked" });
    expect(visible()).toBe(true);
    time.pass(IDLE_MS);
    expect(visible()).toBe(false);
  });
});

describe("the bars stay", () => {
  const holds: Hold[] = ["menu", "mouse", "focus", "notice", "voice"];

  it.each(holds)("while held by %s, and 2 seconds more", (by) => {
    reading();
    send({ type: "held", by });
    expect(visible()).toBe(true);
    time.pass(IDLE_MS * 10);
    send({ type: "clicked" });
    time.pass(CLICK_MS);
    expect(visible()).toBe(true);
    send({ type: "released", by });
    time.pass(IDLE_MS - 1);
    expect(visible()).toBe(true);
    time.pass(1);
    expect(visible()).toBe(false);
  });

  it("until the last of the holds ends", () => {
    reading();
    send({ type: "held", by: "menu" });
    send({ type: "held", by: "mouse" });
    send({ type: "released", by: "menu" });
    time.pass(IDLE_MS * 2);
    expect(visible()).toBe(true);
    send({ type: "released", by: "mouse" });
    time.pass(IDLE_MS);
    expect(visible()).toBe(false);
  });

  it("when the page turns with the mouse over them, as in going back several times", () => {
    reading();
    send({ type: "held", by: "mouse" });
    send({ type: "turned" });
    expect(visible()).toBe(true);
  });

  it("not for the focus when the page turns: it goes back to the book", () => {
    reading();
    send({ type: "held", by: "focus" });
    expect(visible()).toBe(true);
    send({ type: "turned" });
    expect(visible()).toBe(false);
    // The focus leaves the bar only after that.
    send({ type: "released", by: "focus" });
    expect(visible()).toBe(false);
  });

  it("with a hold told twice and released once", () => {
    reading();
    send({ type: "held", by: "menu" });
    send({ type: "held", by: "menu" });
    send({ type: "released", by: "menu" });
    time.pass(IDLE_MS);
    expect(visible()).toBe(false);
    expect(changes.at(-2)).toBe(true);
  });
});

describe("a click that closes something over the book", () => {
  it.each([
    ["a menu of the bars", () => send({ type: "released", by: "menu" })],
    ["something else", () => send({ type: "dismissed" })],
  ])("closes %s and leaves the bars as they were", (_, close) => {
    reading();
    send({ type: "held", by: "menu" });
    close();
    const before = visible();
    send({ type: "clicked" });
    time.pass(CLICK_MS);
    expect(visible()).toBe(before);
  });

  it("does not bring the bars by itself", () => {
    reading();
    send({ type: "dismissed" });
    expect(visible()).toBe(false);
    send({ type: "clicked" });
    time.pass(CLICK_MS);
    expect(visible()).toBe(false);
  });

  it("is only that one: the next click counts", () => {
    reading();
    send({ type: "dismissed" });
    time.pass(DISMISS_MS);
    send({ type: "clicked" });
    time.pass(CLICK_MS);
    expect(visible()).toBe(true);
  });
});

describe("marking an area of the page", () => {
  it("takes the bars away, even with the mouse over them", () => {
    reading();
    send({ type: "held", by: "mouse" });
    expect(visible()).toBe(true);
    send({ type: "aside", on: true });
    expect(visible()).toBe(false);
    mouse(0);
    send({ type: "asked" });
    send({ type: "held", by: "menu" });
    expect(visible()).toBe(false);
  });

  it("gives them back at the end, for as long as when they show by themselves", () => {
    reading();
    send({ type: "aside", on: true });
    send({ type: "aside", on: false });
    expect(visible()).toBe(true);
    time.pass(IDLE_MS);
    expect(visible()).toBe(false);
  });
});

it("tells only the real changes", () => {
  send({ type: "opened" });
  mouse(10);
  mouse(12);
  send({ type: "asked" });
  send({ type: "turned" });
  send({ type: "turned" });
  expect(changes).toEqual([true, false]);
});

it("leaves no timer behind", () => {
  send({ type: "opened" });
  send({ type: "clicked" });
  expect(time.timers()).toBeGreaterThan(0);
  bars.dispose();
  expect(time.timers()).toBe(0);
  time.pass(IDLE_MS * 2);
  expect(changes).toEqual([true]);
});
