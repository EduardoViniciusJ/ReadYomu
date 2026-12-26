import { expect, it, vi } from "vitest";
import type { FoliateRenderer } from "../../vendor/foliate-js/view.js";
import { sideAt } from "../sideClick";
import { edgeTurns } from "./edgeTurns";

const wheel = (deltaY: number, timeStamp: number, ctrlKey = false) => ({ deltaY, timeStamp, ctrlKey }) as WheelEvent;

function scrolling(flow = "scrolled") {
  const page = { start: 0, end: 500, viewSize: 2000, getAttribute: () => flow };
  const turn = vi.fn();
  return { page, turn, onWheel: edgeTurns(() => page as unknown as FoliateRenderer, turn) };
}

it("goes on to the next chapter only with a new movement from the end of this one", () => {
  const { page, turn, onWheel } = scrolling();
  onWheel(wheel(100, 1000));
  Object.assign(page, { start: 1500, end: 2000 });
  // The movement that reached the end is still going.
  onWheel(wheel(100, 1100));
  onWheel(wheel(100, 1200));
  expect(turn).not.toHaveBeenCalled();
  onWheel(wheel(100, 1900));
  expect(turn).toHaveBeenCalledExactlyOnceWith(1);
  onWheel(wheel(-100, 2900));
  expect(turn).toHaveBeenCalledOnce();
});

it("goes back from the start, and leaves the zoom and the pages alone", () => {
  const { turn, onWheel } = scrolling();
  onWheel(wheel(-100, 1000, true));
  expect(turn).not.toHaveBeenCalled();
  onWheel(wheel(-100, 2000));
  expect(turn).toHaveBeenCalledExactlyOnceWith(-1);
  const paged = scrolling("paginated");
  paged.onWheel(wheel(-100, 1000));
  expect(paged.turn).not.toHaveBeenCalled();
});

it("finds the side of a click, in wide and in narrow books", () => {
  expect([0, 100, 500, 900, 1000].map((x) => sideAt(x, 1000))).toEqual(["left", "left", null, "right", "right"]);
  expect([179, 181, 2219, 2221].map((x) => sideAt(x, 2400))).toEqual(["left", null, null, "right"]);
  expect([20, 60, 100].map((x) => sideAt(x, 120))).toEqual(["left", null, "right"]);
  expect(sideAt(-5, 1000)).toBeNull();
});
