import type { HighlightColor } from "../../contracts";
import { FLASH_MS, pulse } from "../highlightNav/flash";

const SVG = "http://www.w3.org/2000/svg";
const DOT = 4;

/** Draws a highlight over the page; a dot at its end says it has a note. The colors are in styles.css. */
export function drawHighlight(color: HighlightColor, hasNote: boolean, flashing = false) {
  return (rects: DOMRect[]): SVGElement => {
    const group = document.createElementNS(SVG, "g");
    const paint = document.createElementNS(SVG, "g");
    paint.style.fill = `var(--highlight-${color})`;
    paint.style.opacity = "var(--highlight-opacity)";
    group.style.mixBlendMode = "var(--highlight-blend)";
    for (const { left, top, width, height } of rects) paint.append(shape("rect", { x: left, y: top, width, height }));
    group.append(paint);
    const last = rects.at(-1);
    if (hasNote && last) {
      const dot = shape("circle", { cx: last.right, cy: last.top, r: DOT });
      dot.style.fill = `var(--highlight-${color})`;
      dot.style.stroke = "currentColor";
      group.append(dot);
    }
    if (flashing) group.append(outline(rects, color));
    return group;
  };
}

/** The blink: a frame around each line, which takes itself away. */
function outline(rects: DOMRect[], color: HighlightColor): SVGElement {
  const frame = document.createElementNS(SVG, "g");
  frame.setAttribute("data-flash", "");
  frame.style.fill = "none";
  frame.style.stroke = `var(--highlight-${color})`;
  frame.style.strokeWidth = "3";
  for (const { left, top, width, height } of rects) frame.append(shape("rect", { x: left - 2, y: top - 2, width: width + 4, height: height + 4 }));
  pulse(frame);
  setTimeout(() => frame.remove(), FLASH_MS);
  return frame;
}

function shape(name: string, attributes: Record<string, number>): SVGElement {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}
