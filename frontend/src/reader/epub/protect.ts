import type { BookViewControls } from "../types";

/**
 * Runs from the app on every page the book shows (the page itself runs nothing):
 * applies the styles the cleaning moved aside, keeps links from navigating the
 * frame, and lets the arrow keys turn the page while the book has the focus.
 */
export function protectPage(doc: Document, controls: BookViewControls) {
  applyMovedStyles(doc);
  // foliate handles `a[href]`; any other link (SVG xlink:href, <area>, a link the
  // cleaning disarmed) would navigate the frame into an error page.
  const stopLink = (event: MouseEvent) => {
    // The target comes from the frame's realm, so `instanceof Element` would be false.
    const link = (event.target as Element | null)?.closest?.("a, area");
    if (link && (event.type === "auxclick" || !link.matches("a[href]"))) event.preventDefault();
  };
  doc.addEventListener("click", stopLink, true);
  doc.addEventListener("auxclick", stopLink, true);
  doc.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowLeft") controls.goLeft();
    else if (event.key === "ArrowRight") controls.goRight();
  });
}

/** The CSP blocks style attributes; setting the same CSS through the CSSOM is allowed. */
function applyMovedStyles(doc: Document) {
  for (const el of doc.querySelectorAll<HTMLElement | SVGElement>("[data-ry-style]")) {
    el.style.cssText = el.getAttribute("data-ry-style") ?? "";
  }
}
