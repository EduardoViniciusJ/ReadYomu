import { type KeyboardEvent, type RefObject, useRef, type WheelEvent } from "react";

/** One movement of a touchpad sends many events: only the first turns the page. */
export const TURN_PAUSE = 300;

/** One screen at a time: scrolling past the end of a page goes to the next one. */
export function useEdgeTurns(scroller: RefObject<HTMLElement | null>, paged: boolean, step: (direction: 1 | -1) => void) {
  const turnedAt = useRef(-Infinity);
  const atEdge = (direction: 1 | -1) => {
    const element = scroller.current;
    if (!element) return false;
    return direction === 1 ? element.scrollTop + element.clientHeight >= element.scrollHeight - 1 : element.scrollTop <= 0;
  };
  return {
    onWheel: ({ ctrlKey, deltaY, timeStamp }: WheelEvent) => {
      if (!paged || ctrlKey || deltaY === 0) return;
      const direction = deltaY > 0 ? 1 : -1;
      if (!atEdge(direction) || timeStamp - turnedAt.current < TURN_PAUSE) return;
      turnedAt.current = timeStamp;
      step(direction);
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (!paged || event.altKey || (event.target as Element).closest("button, a, input")) return;
      const back = event.key === "PageUp" || (event.key === " " && event.shiftKey);
      if (!back && event.key !== "PageDown" && event.key !== " ") return;
      const direction = back ? -1 : 1;
      if (!atEdge(direction)) return;
      event.preventDefault();
      step(direction);
    },
  };
}
