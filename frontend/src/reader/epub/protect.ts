/**
 * Runs from the app on every page the book shows (the page itself runs nothing):
 * applies the styles the cleaning moved aside, keeps links from navigating the
 * frame, and passes the keys and Ctrl with the mouse wheel on to the app.
 */
export function protectPage(doc: Document) {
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
    const { key, code, ctrlKey, shiftKey, altKey, metaKey, repeat } = event;
    const copy = new KeyboardEvent("keydown", { key, code, ctrlKey, shiftKey, altKey, metaKey, repeat, bubbles: true, cancelable: true });
    // On the app's <body>, so an open popover hears Escape too.
    if (!document.body.dispatchEvent(copy)) event.preventDefault();
  });
  // Ctrl with the wheel changes the size of the text, never the zoom of the WebView.
  doc.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const { deltaX, deltaY, deltaMode, ctrlKey } = event;
      document.body.dispatchEvent(new WheelEvent("wheel", { deltaX, deltaY, deltaMode, ctrlKey, bubbles: true, cancelable: true }));
    },
    { passive: false },
  );
}

/** The CSP blocks style attributes; setting the same CSS through the CSSOM is allowed. */
function applyMovedStyles(doc: Document) {
  for (const el of doc.querySelectorAll<HTMLElement | SVGElement>("[data-ry-style]")) {
    el.style.cssText = el.getAttribute("data-ry-style") ?? "";
  }
}
