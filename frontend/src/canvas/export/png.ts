import type { Clip, Item, Paint, Scene } from "./scene";

/** The board at twice its size: its letters stay sharp. */
const SCALE = 2;
/** The browser draws nothing on a canvas over its limit, without a word. */
const MAX_SIDE = 16_000;
const MAX_PIXELS = 100_000_000;

export function scaleFor({ w, h }: { w: number; h: number }): number {
  return Math.min(SCALE, MAX_SIDE / w, MAX_SIDE / h, Math.sqrt(MAX_PIXELS / (w * h)));
}

export const isReduced = (scale: number) => scale < SCALE;

type Context = CanvasRenderingContext2D;

/** `picture` gives null for one that cannot be opened: it is not drawn. */
export async function paintBoard(context: Context, { bounds, background, items }: Scene, scale: number, picture: (id: string) => Promise<ImageBitmap | null>) {
  context.setTransform(scale, 0, 0, scale, -bounds.x * scale, -bounds.y * scale);
  context.lineJoin = "round";
  context.textBaseline = "alphabetic";
  context.imageSmoothingQuality = "high";
  paint(context, background, () => context.fillRect(bounds.x, bounds.y, bounds.w, bounds.h));
  for (const item of items) {
    if (item.kind === "text") inside(context, item.clip, () => write(context, item));
    else if (item.kind === "picture") {
      // One at a time: many open together would not fit in memory.
      const bitmap = await picture(item.id);
      if (!bitmap) continue;
      inside(context, item.clip, () => context.drawImage(bitmap, item.x, item.y, item.w, item.h));
      bitmap.close();
    } else drawShape(context, item);
  }
}

function drawShape(context: Context, item: Extract<Item, { kind: "box" | "path" }>) {
  const path = item.kind === "path" ? new Path2D(item.d) : new Path2D();
  if (item.kind === "box") path.roundRect(item.x, item.y, item.w, item.h, item.radius);
  if (item.fill) paint(context, item.fill, () => context.fill(path));
  if (!item.stroke || item.width <= 0) return;
  context.lineWidth = item.width;
  paint(context, item.stroke, () => context.stroke(path));
}

function write(context: Context, { text, x, y, size, weight, family, color }: Extract<Item, { kind: "text" }>) {
  context.font = `${weight} ${size}px ${family}`;
  paint(context, color, () => context.fillText(text, x, y));
}

function paint(context: Context, { hex, alpha }: Paint, draw: () => void) {
  context.fillStyle = hex;
  context.strokeStyle = hex;
  context.globalAlpha = alpha;
  draw();
  context.globalAlpha = 1;
}

function inside(context: Context, clip: Clip | null, draw: () => void) {
  if (!clip) return draw();
  context.save();
  context.beginPath();
  context.roundRect(clip.x, clip.y, clip.w, clip.h, clip.radius);
  context.clip();
  draw();
  context.restore();
}
