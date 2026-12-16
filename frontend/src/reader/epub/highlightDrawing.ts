import type { HighlightColor } from "../../contracts";

const SVG = "http://www.w3.org/2000/svg";
const DOT = 4;

/** Draws a highlight over the page; a dot at its end says it has a note. The colors are in styles.css. */
export function drawHighlight(color: HighlightColor, hasNote: boolean) {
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
    return group;
  };
}

function shape(name: string, attributes: Record<string, number>): SVGElement {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}
