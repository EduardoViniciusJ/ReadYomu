import type { ImageArea } from "./engine";

/** A canvas holds its pixels until resized; zero it so the memory goes now. */
export function free(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

/** pdf.js keeps six numbers per image: the x and y of a corner and of the two beside it. */
export function areasOf(coordinates: ArrayLike<number> | null): ImageArea[] {
  const numbers = Array.from(coordinates ?? []);
  const areas: ImageArea[] = [];
  for (let at = 0; at + 6 <= numbers.length; at += 6) {
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0, x3 = 0, y3 = 0] = numbers.slice(at, at + 6);
    areas.push([
      [x1, y1],
      [x2, y2],
      [x3, y3],
    ]);
  }
  return areas;
}

/** Copies only the images of a drawn page, to lie over it with their own colors. */
export function copyImages(page: HTMLCanvasElement, copy: HTMLCanvasElement, areas: ImageArea[]) {
  if (areas.length === 0) return;
  copy.width = page.width;
  copy.height = page.height;
  const context = copy.getContext("2d");
  if (!context) return;
  context.beginPath();
  for (const [corner, next, opposite] of areas) {
    const point = ([x, y]: [number, number]) => [x * page.width, y * page.height] as const;
    const last: [number, number] = [next[0] + opposite[0] - corner[0], next[1] + opposite[1] - corner[1]];
    context.moveTo(...point(corner));
    context.lineTo(...point(next));
    context.lineTo(...point(last));
    context.lineTo(...point(opposite));
    context.closePath();
  }
  context.clip();
  context.drawImage(page, 0, 0);
}
