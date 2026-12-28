// The figures of a page, to be opened large with a click.
import type { MouseEvent } from "react";
import type { PageRect } from "../../contracts";
import type { ImageArea } from "./engine";
import { union } from "./pieces";

/** Smaller than this part of the page, on both sides, it is a bullet or an icon. */
const SMALL = 0.06;
/** More than this part of the page is the page itself, as in a scanned book. */
const WHOLE_PAGE = 0.8;
/** Closer than this, two images are one picture: some PDFs cut them in strips. */
const TOUCHING = 0.003;
/** A page with more images than this has a pattern, not figures. */
const MOST = 300;

export function figuresOf(images: ImageArea[]): PageRect[] {
  if (images.length > MOST) return [];
  const figures: PageRect[] = [];
  for (const image of images) {
    let next = boxOf(image);
    for (let at = figures.findIndex((one) => isTouching(one, next)); at >= 0; at = figures.findIndex((one) => isTouching(one, next))) {
      next = union(next, figures[at] as PageRect);
      figures.splice(at, 1);
    }
    figures.push(next);
  }
  return figures.filter(({ w, h }) => (w > SMALL || h > SMALL) && w * h < WHOLE_PAGE);
}

/** The fourth corner follows from the other three. */
function boxOf([corner, next, opposite]: ImageArea): PageRect {
  const last = [next[0] + opposite[0] - corner[0], next[1] + opposite[1] - corner[1]] as const;
  const sides = (axis: 0 | 1) => {
    const values = [corner[axis], next[axis], opposite[axis], last[axis]].map((value) => Math.min(Math.max(value, 0), 1));
    return [Math.min(...values), Math.max(...values)] as const;
  };
  const [[left, right], [top, bottom]] = [sides(0), sides(1)];
  return { x: left, y: top, w: right - left, h: bottom - top };
}

function isTouching(a: PageRect, b: PageRect): boolean {
  return a.x <= b.x + b.w + TOUCHING && b.x <= a.x + a.w + TOUCHING && a.y <= b.y + b.h + TOUCHING && b.y <= a.y + a.h + TOUCHING;
}

/** The figure under a click. The text of the page is over it. */
export function figureAt({ target, clientX, clientY }: MouseEvent): HTMLElement | undefined {
  const sheet = target instanceof Element ? target.closest("[data-sheet]") : null;
  return Array.from(sheet?.querySelectorAll<HTMLElement>("[data-figure]") ?? []).find((figure) => {
    const { left, top, right, bottom } = figure.getBoundingClientRect();
    return clientX >= left && clientX <= right && clientY >= top && clientY <= bottom;
  });
}
