/** How much of each side of the book turns the page, and its limits in CSS pixels. */
const SHARE = 0.15;
const LEAST = 40;
const MOST = 180;

/** The side of the book a click landed on, `x` pixels from its left; null for the middle. */
export function sideAt(x: number, width: number): "left" | "right" | null {
  const zone = Math.min(Math.max(width * SHARE, LEAST), MOST, width / 3);
  if (x >= 0 && x < zone) return "left";
  return x <= width && x > width - zone ? "right" : null;
}
