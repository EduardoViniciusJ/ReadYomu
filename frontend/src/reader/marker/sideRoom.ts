import { type RefObject, useEffect, useState } from "react";
import type { BookFormat, ReadingSettings } from "../../contracts";
import { columnLayout } from "../epub/columns";

/** The room beside the page that the sign of the marker mode needs, in pixels. */
export const SIGN_ROOM = 40;

/** From the left of the area of the book to where the page, or its text, starts. */
export function sideRoom(area: HTMLElement, format: BookFormat, settings: ReadingSettings): number {
  const width = area.clientWidth;
  // Not laid out yet.
  if (width === 0) return SIGN_ROOM;
  if (format === "pdf") {
    const page = area.querySelector("[data-page]");
    return page ? page.getBoundingClientRect().left - area.getBoundingClientRect().left : SIGN_ROOM;
  }
  const inside = width - 2 * settings.pageMargin;
  const columns = settings.textFlow === "scroll" ? "one" : settings.columns;
  const { textWidth } = columnLayout(columns, settings.columnWidth, inside);
  return (width - Math.min(textWidth, inside)) / 2;
}

/** Whether the margin beside the page is too narrow for the sign; follows the size and the zoom. */
export function useNarrowMargin(sign: RefObject<HTMLElement | null>, format: BookFormat, settings: ReadingSettings) {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const area = sign.current?.parentElement;
    if (!area) return;
    const measure = () => setNarrow(sideRoom(area, format, settings) < SIGN_ROOM);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(area);
    // The pages of a PDF are drawn later, and the zoom changes their style.
    const changed = new MutationObserver(measure);
    changed.observe(area, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] });
    return () => {
      resized.disconnect();
      changed.disconnect();
    };
  }, [sign, format, settings]);
  return narrow;
}
