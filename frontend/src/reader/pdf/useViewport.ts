import { type RefObject, useLayoutEffect, useState } from "react";
import type { Viewport } from "./fit";

/** The pages are drawn again this long after the window stops changing size. */
export const RESIZE_DELAY = 150;

/** The size of the scroller, followed as the window and the side panel change it. */
export function useViewport(scroller: RefObject<HTMLElement | null>) {
  const [viewport, setViewport] = useState<Viewport>({ width: 0, height: 0 });
  /** Until it stops, the pages only stretch: drawing them at every pixel would be too slow. */
  const [resizing, setResizing] = useState(false);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const size = () => ({ width: element.clientWidth, height: element.clientHeight });
    let last = size();
    setViewport(last);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const next = size();
      if (next.width === last.width && next.height === last.height) return;
      last = next;
      setViewport(next);
      setResizing(true);
      clearTimeout(timer);
      timer = setTimeout(() => setResizing(false), RESIZE_DELAY);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [scroller]);
  return { viewport, resizing };
}
