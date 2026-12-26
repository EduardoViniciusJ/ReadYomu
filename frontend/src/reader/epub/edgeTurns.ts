import type { FoliateRenderer } from "../../vendor/foliate-js/view.js";

/** Between two movements of the wheel or of the fingers. */
const NEW_GESTURE = 200;

/**
 * Scrolling, a chapter ends at the end of its page. A new movement of the wheel from there
 * goes on to the next one; the end of the movement that got there does not.
 */
export function edgeTurns(renderer: () => FoliateRenderer | undefined, turn: (direction: 1 | -1) => void) {
  let last = -Infinity;
  return ({ ctrlKey, deltaY, timeStamp }: WheelEvent) => {
    const isNew = timeStamp - last > NEW_GESTURE;
    last = timeStamp;
    const page = renderer();
    if (!isNew || ctrlKey || deltaY === 0 || page?.getAttribute("flow") !== "scrolled") return;
    const { start = 0, end = 0, viewSize = 0 } = page;
    if (deltaY > 0 ? viewSize - end <= 2 : start <= 0) turn(deltaY > 0 ? 1 : -1);
  };
}
