import type { HoverPreview } from "../useHoverPreview";

/** What to show of a link; null when it has no preview. */
type Describe<T> = (link: Element) => { rect: () => DOMRect; load: () => Promise<T | null> } | null;

/** Tells which link of a page of the book the mouse is on. The page itself runs nothing. */
export function hoveredLink<T>(doc: Document, hover: HoverPreview<T>, describe: Describe<T>) {
  let last: Element | null = null;
  const leave = () => {
    if (last) hover.out();
    last = null;
  };
  doc.addEventListener("mouseover", (event) => {
    // The target comes from the frame's realm, so `instanceof Element` would be false.
    const link = (event.target as Element | null)?.closest?.("a[href]") ?? null;
    if (link === last) return;
    leave();
    const selecting = event.buttons !== 0 || doc.getSelection()?.isCollapsed === false;
    const shown = link && !selecting ? describe(link) : null;
    if (!link || !shown) return;
    last = link;
    hover.over(link, shown.rect, shown.load);
  });
  // Out of the frame, to the balloon or anywhere else.
  doc.addEventListener("mouseout", (event) => event.relatedTarget === null && leave());
  for (const name of ["mousedown", "wheel"]) {
    doc.addEventListener(
      name,
      () => {
        last = null;
        hover.close();
      },
      { passive: true },
    );
  }
}
