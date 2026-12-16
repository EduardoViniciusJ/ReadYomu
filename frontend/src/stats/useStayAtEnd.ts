import { type RefObject, useLayoutEffect } from "react";

/**
 * Opens a sideways scroller at its end and keeps it there when the window changes
 * size, until the user scrolls away. Only the scroll moves, never the focus.
 */
export function useStayAtEnd(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const scroller = ref.current;
    if (!scroller) return;
    let atEnd = true;
    const follow = () => {
      if (atEnd) scroller.scrollLeft = scroller.scrollWidth;
    };
    const onScroll = () => {
      // Zoom leaves fractions of a pixel.
      atEnd = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 1;
    };
    follow();
    scroller.addEventListener("scroll", onScroll);
    const observer = new ResizeObserver(follow);
    observer.observe(scroller);
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [ref]);
}
